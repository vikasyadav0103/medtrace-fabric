package com.example.fabric.api;

import io.jsonwebtoken.Claims;
import io.jsonwebtoken.JwtException;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Date;

@Service
public class JwtService {

    private final SecretKey key;
    private final String issuer;
    private final long accessTokenSeconds;

    public JwtService(
            @Value("${app.security.jwt.secret}") String secret,
            @Value("${app.security.jwt.issuer}") String issuer,
            @Value("${app.security.jwt.access-token-seconds}") long accessTokenSeconds) {
        if (secret == null || secret.getBytes(StandardCharsets.UTF_8).length < 32) {
            throw new IllegalStateException("app.security.jwt.secret must be at least 32 bytes of UTF-8");
        }
        if (issuer == null || issuer.isBlank()) {
            throw new IllegalStateException("app.security.jwt.issuer must not be blank");
        }
        if (accessTokenSeconds <= 0) {
            throw new IllegalStateException("app.security.jwt.access-token-seconds must be positive");
        }
        this.key = Keys.hmacShaKeyFor(secret.getBytes(StandardCharsets.UTF_8));
        this.issuer = issuer.trim();
        this.accessTokenSeconds = accessTokenSeconds;
    }

    public long accessTokenSeconds() {
        return accessTokenSeconds;
    }

    public String createAccessToken(String username, String role) {
        Instant now = Instant.now();
        return Jwts.builder()
                .issuer(issuer)
                .subject(username)
                .claim("role", role)
                .issuedAt(Date.from(now))
                .expiration(Date.from(now.plusSeconds(accessTokenSeconds)))
                .signWith(key, Jwts.SIG.HS256)
                .compact();
    }

    public AccessTokenClaims parseAccessToken(String token) {
        try {
            Claims claims = Jwts.parser()
                    .verifyWith(key)
                    .build()
                    .parseSignedClaims(token)
                    .getPayload();
            String username = claims.getSubject();
            String role = claims.get("role", String.class);
            if (!issuer.equals(claims.getIssuer()) || username == null || username.isBlank()
                    || role == null || role.isBlank()) {
                throw new JwtException("Access token has invalid claims");
            }
            return new AccessTokenClaims(username, role);
        } catch (JwtException | IllegalArgumentException e) {
            throw new JwtException("Invalid or expired access token", e);
        }
    }

    public record AccessTokenClaims(String username, String role) {}
}
