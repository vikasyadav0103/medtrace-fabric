CREATE TABLE IF NOT EXISTS app_users (
    id BIGSERIAL PRIMARY KEY,
    username VARCHAR(64) NOT NULL UNIQUE,
    password_hash VARCHAR(100) NOT NULL,
    app_role VARCHAR(32) NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS refresh_tokens (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
    token_hash CHAR(64) NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user_id ON refresh_tokens(user_id);

-- Local demo users. Plaintext passwords are elena-pw, marcus-pw, priya-pw, and david-pw.
-- Replace or remove these seed rows and rotate credentials before any non-local use.
INSERT INTO app_users (username, password_hash, app_role) VALUES
    ('elena', '$2a$10$wnVYJtz4ooZlBt.RrA70EOLp9hAsGpXBaiEPOsIRkL1qr2MvyLEPe', 'manufacturer'),
    ('marcus', '$2a$10$8QWscsq9e07t5ju26/VSWe7Ybvu6njzImppHIWIDArbIfzzyYwr8y', 'logistics'),
    ('priya', '$2a$10$Okjr8pySVVLoyOxjo7hP3OOazjfq7P0ZgFK7DGLuQ5BgYEmcj96d6', 'retailer'),
    ('david', '$2a$10$b3XSEy6gDkKkO5aocAi7IO.HdfHDYtw0vE1nVifp5QQJKIa9pGvwa', 'auditor')
ON CONFLICT (username) DO NOTHING;
