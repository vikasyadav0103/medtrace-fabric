package com.example.fabric.api;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.core.userdetails.User;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.crypto.factory.PasswordEncoderFactories;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.provisioning.InMemoryUserDetailsManager;
import org.springframework.security.web.SecurityFilterChain;

import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;

@Configuration
@EnableMethodSecurity
public class SecurityConfig {

    private static final Set<String> ALLOWED_ROLES = Set.of("manufacturer", "logistics", "retailer", "auditor");

    @Bean
    public PasswordEncoder passwordEncoder() {
        return PasswordEncoderFactories.createDelegatingPasswordEncoder();
    }

    @Bean
    public UserDetailsService userDetailsService(
            @Value("${app.security.username}") String username,
            @Value("${app.security.password}") String password,
            @Value("${app.security.role}") String role) {
        String normalizedUser = username.trim();
        String normalizedRole = role.trim().toLowerCase();
        if (normalizedUser.isEmpty()) {
            throw new IllegalStateException("app.security.username must not be blank");
        }
        if (!ALLOWED_ROLES.contains(normalizedRole)) {
            throw new IllegalStateException("app.security.role must be one of " + ALLOWED_ROLES + ", got: " + role);
        }
        if (!password.startsWith("{") || password.indexOf('}') < 2) {
            throw new IllegalStateException(
                    "app.security.password must be an encoded Spring Security password (for example {bcrypt}$2a$10$...); plaintext is not allowed");
        }
        UserDetails user = User.withUsername(normalizedUser)
                .password(password)
                .roles(normalizedRole.toUpperCase())
                .build();
        return new InMemoryUserDetailsManager(user);
    }

    @Bean
    public SecurityFilterChain securityFilterChain(HttpSecurity http, ObjectMapper objectMapper) throws Exception {
        http
                .csrf(AbstractHttpConfigurer::disable)
                .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .httpBasic(Customizer.withDefaults())
                .authorizeHttpRequests(auth -> auth.anyRequest().authenticated())
                .exceptionHandling(errors -> errors
                        .authenticationEntryPoint((request, response, exception) -> {
                            response.setHeader("WWW-Authenticate", "Basic realm=\"FabricLedger\"");
                            writeError(response, objectMapper, HttpServletResponse.SC_UNAUTHORIZED,
                                    "Unauthorized", "Authentication required: send HTTP Basic credentials.");
                        })
                        .accessDeniedHandler((request, response, exception) ->
                                writeError(response, objectMapper, HttpServletResponse.SC_FORBIDDEN,
                                        "Forbidden",
                                        "ACCESS_DENIED_ROLE: authenticated user lacks the app role required for this operation.")));
        return http.build();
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
}
