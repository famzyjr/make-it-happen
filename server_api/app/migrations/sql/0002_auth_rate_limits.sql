CREATE TABLE auth_rate_limits (
    scope TEXT NOT NULL CHECK (
        scope IN (
            'login_ip',
            'login_ip_email',
            'login_email',
            'register_ip',
            'register_email'
        )
    ),
    key_digest TEXT NOT NULL CHECK (key_digest ~ '^[0-9a-f]{64}$'),
    window_seconds INTEGER NOT NULL CHECK (window_seconds > 0),
    window_start TIMESTAMPTZ NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    attempts INTEGER NOT NULL CHECK (attempts > 0),
    CHECK (expires_at > window_start),
    PRIMARY KEY (scope, key_digest, window_seconds, window_start)
);

CREATE INDEX idx_auth_rate_limits_expires_at
    ON auth_rate_limits (expires_at);

CREATE TABLE auth_rate_limit_capacity (
    id SMALLINT PRIMARY KEY CHECK (id = 1),
    active_rows INTEGER NOT NULL CHECK (active_rows >= 0)
);

INSERT INTO auth_rate_limit_capacity (id, active_rows) VALUES (1, 0);
