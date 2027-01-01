package com.example.fabric.api;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Set;

@Service
public class AuthService {

    private static final Set<String> ALLOWED_ROLES = Set.of("manufacturer", "logistics", "retailer", "auditor");

    private final JdbcTemplate jdbc;
    private final PasswordEncoder passwordEncoder;
    private final JwtService jwtService;
    private final String apiRole;
    private final long refreshTokenSeconds;
    private final SecureRandom secureRandom = new SecureRandom();

    public AuthService(
            JdbcTemplate jdbc,
            PasswordEncoder passwordEncoder,
            JwtService jwtService,
            @Value("${app.security.role}") String role,
            @Value("${app.security.jwt.refresh-token-seconds}") long refreshTokenSeconds) {
        this.jdbc = jdbc;
        this.passwordEncoder = passwordEncoder;
        this.jwtService = jwtService;
        this.apiRole = role == null ? "" : role.trim().toLowerCase();
        if (!ALLOWED_ROLES.contains(this.apiRole)) {
            throw new IllegalStateException("app.security.role must be one of " + ALLOWED_ROLES + ", got: " + role);
        }
        if (refreshTokenSeconds <= 0) {
            throw new IllegalStateException("app.security.jwt.refresh-token-seconds must be positive");
        }
        this.refreshTokenSeconds = refreshTokenSeconds;
    }

    public TokenResponse login(String username, String password) {
        String normalizedUser = username == null ? "" : username.trim();
        String submittedPassword = password == null ? "" : password;
        UserRow user = jdbc.query(
                        "SELECT id, username, password_hash, app_role, enabled FROM app_users WHERE username = ?",
                        (rs, rowNum) -> new UserRow(
                                rs.getLong("id"),
                                rs.getString("username"),
                                rs.getString("password_hash"),
                                rs.getString("app_role"),
                                rs.getBoolean("enabled")),
                        normalizedUser)
                .stream()
                .findFirst()
                .orElse(null);
        if (user == null || !user.enabled() || !apiRole.equals(user.role())
                || !passwordEncoder.matches(submittedPassword, user.passwordHash())) {
            throw new BadCredentialsException("Invalid username or password for this API role.");
        }
        return issueTokens(user.id(), user.username(), user.role());
    }

    @Transactional
    public TokenResponse refresh(String rawRefreshToken) {
        String raw = rawRefreshToken == null ? "" : rawRefreshToken.trim();
        if (raw.isEmpty()) {
            throw new BadCredentialsException("Invalid or expired refresh token.");
        }
        String tokenHash = sha256(raw);
        RefreshRow token = jdbc.query(
                        "SELECT rt.id, rt.expires_at, rt.revoked_at, u.id AS user_id, u.username, "
                                + "u.app_role, u.enabled FROM refresh_tokens rt "
                                + "JOIN app_users u ON u.id = rt.user_id WHERE rt.token_hash = ?",
                        (rs, rowNum) -> new RefreshRow(
                                rs.getLong("id"),
                                rs.getLong("user_id"),
                                rs.getTimestamp("expires_at").toInstant(),
                                rs.getTimestamp("revoked_at") == null
                                        ? null
                                        : rs.getTimestamp("revoked_at").toInstant(),
                                rs.getString("username"),
                                rs.getString("app_role"),
                                rs.getBoolean("enabled")),
                        tokenHash)
                .stream()
                .findFirst()
                .orElse(null);
        Instant now = Instant.now();
        if (token == null || token.revokedAt() != null || !token.expiresAt().isAfter(now)
                || !token.enabled() || !apiRole.equals(token.role())) {
            throw new BadCredentialsException("Invalid or expired refresh token.");
        }
        int rotated = jdbc.update(
                "UPDATE refresh_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL",
                Timestamp.from(now), token.id());
        if (rotated != 1) {
            throw new BadCredentialsException("Invalid or expired refresh token.");
        }
        return issueTokens(token.userId(), token.username(), token.role());
    }

    public void logout(String rawRefreshToken) {
        if (rawRefreshToken == null || rawRefreshToken.isBlank()) {
            return;
        }
        jdbc.update(
                "UPDATE refresh_tokens SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL",
                Timestamp.from(Instant.now()), sha256(rawRefreshToken.trim()));
    }

    private TokenResponse issueTokens(long userId, String username, String role) {
        String accessToken = jwtService.createAccessToken(username, role);
        String rawRefreshToken = newRefreshToken();
        Instant expiresAt = Instant.now().plusSeconds(refreshTokenSeconds);
        jdbc.update(
                "INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES (?, ?, ?)",
                userId, sha256(rawRefreshToken), Timestamp.from(expiresAt));
        return new TokenResponse(
                accessToken,
                rawRefreshToken,
                "Bearer",
                jwtService.accessTokenSeconds(),
                role,
                username);
    }

    private String newRefreshToken() {
        byte[] bytes = new byte[32];
        secureRandom.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    private static String sha256(String value) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(digest.digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 is not available", e);
        }
    }

    public record TokenResponse(String accessToken, String refreshToken, String tokenType,
                                long expiresIn, String role, String username) {}

    private record UserRow(long id, String username, String passwordHash, String role, boolean enabled) {}

    private record RefreshRow(long id, long userId, Instant expiresAt, Instant revokedAt,
                              String username, String role, boolean enabled) {}
}
