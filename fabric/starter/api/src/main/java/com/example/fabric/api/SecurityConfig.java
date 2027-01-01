package com.example.fabric.api;

import com.fasterxml.jackson.databind.ObjectMapper;
import io.jsonwebtoken.JwtException;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpHeaders;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

@Configuration
@EnableMethodSecurity
public class SecurityConfig {

    private static final Set<String> ALLOWED_ROLES = Set.of("manufacturer", "logistics", "retailer", "auditor");

    @Bean
    public PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    @Bean
    public SecurityFilterChain securityFilterChain(
            HttpSecurity http,
            ObjectMapper objectMapper,
            JwtService jwtService,
            @Value("${app.security.role}") String role) throws Exception {
        String apiRole = normalizeRole(role);
        http
                .csrf(AbstractHttpConfigurer::disable)
                .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .httpBasic(AbstractHttpConfigurer::disable)
                .formLogin(AbstractHttpConfigurer::disable)
                .logout(AbstractHttpConfigurer::disable)
                .authorizeHttpRequests(auth -> auth
                        .requestMatchers("/api/auth/login", "/api/auth/refresh", "/api/auth/logout").permitAll()
                        .requestMatchers("/error").permitAll()
                        .anyRequest().authenticated())
                .exceptionHandling(errors -> errors
                        .authenticationEntryPoint((request, response, exception) -> {
                            response.setHeader(HttpHeaders.WWW_AUTHENTICATE, "Bearer realm=\"FabricLedger\"");
                            writeError(response, objectMapper, HttpServletResponse.SC_UNAUTHORIZED,
                                    "Unauthorized", "Authentication required: send a valid Bearer access token.");
                        })
                        .accessDeniedHandler((request, response, exception) ->
                                writeError(response, objectMapper, HttpServletResponse.SC_FORBIDDEN,
                                        "Forbidden",
                                        "ACCESS_DENIED_ROLE: authenticated user lacks the app role required for this operation.")))
                .addFilterBefore(new JwtAuthenticationFilter(jwtService, apiRole, objectMapper),
                        UsernamePasswordAuthenticationFilter.class);
        return http.build();
    }

    private static String normalizeRole(String role) {
        String normalized = role == null ? "" : role.trim().toLowerCase(Locale.ROOT);
        if (!ALLOWED_ROLES.contains(normalized)) {
            throw new IllegalStateException("app.security.role must be one of " + ALLOWED_ROLES + ", got: " + role);
        }
        return normalized;
    }

    private static void writeError(HttpServletResponse response, ObjectMapper objectMapper,
                                   int status, String error, String message) throws IOException {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("status", status);
        body.put("error", error);
        body.put("message", message);
        response.setStatus(status);
        response.setContentType("application/json");
        objectMapper.writeValue(response.getOutputStream(), body);
    }

    private static final class JwtAuthenticationFilter extends OncePerRequestFilter {
        private final JwtService jwtService;
        private final String apiRole;
        private final ObjectMapper objectMapper;

        private JwtAuthenticationFilter(JwtService jwtService, String apiRole, ObjectMapper objectMapper) {
            this.jwtService = jwtService;
            this.apiRole = apiRole;
            this.objectMapper = objectMapper;
        }

        @Override
        protected boolean shouldNotFilter(HttpServletRequest request) {
            String path = request.getServletPath();
            return path != null && path.startsWith("/api/auth/");
        }

        @Override
        protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
                throws ServletException, IOException {
            String header = request.getHeader(HttpHeaders.AUTHORIZATION);
            if (header == null || !header.startsWith("Bearer ")) {
                chain.doFilter(request, response);
                return;
            }
            String token = header.substring(7).trim();
            if (token.isEmpty()) {
                unauthorized(response);
                return;
            }
            try {
                JwtService.AccessTokenClaims claims = jwtService.parseAccessToken(token);
                String tokenRole = claims.role().trim().toLowerCase(Locale.ROOT);
                if (!apiRole.equals(tokenRole)) {
                    unauthorized(response);
                    return;
                }
                var authorities = List.of(new SimpleGrantedAuthority("ROLE_" + tokenRole.toUpperCase(Locale.ROOT)));
                var authentication = new UsernamePasswordAuthenticationToken(claims.username(), null, authorities);
                SecurityContextHolder.getContext().setAuthentication(authentication);
                chain.doFilter(request, response);
            } catch (JwtException | IllegalArgumentException e) {
                SecurityContextHolder.clearContext();
                unauthorized(response);
            }
        }

        private void unauthorized(HttpServletResponse response) throws IOException {
            response.setHeader(HttpHeaders.WWW_AUTHENTICATE, "Bearer realm=\"FabricLedger\"");
            writeError(response, objectMapper, HttpServletResponse.SC_UNAUTHORIZED,
                    "Unauthorized", "Authentication required: send a valid Bearer access token.");
        }
    }
}
