-- Bankai SQLite Migration (v3)
-- Expands llm_providers.provider CHECK constraint to permit 'gemini' on existing databases.

CREATE TABLE llm_providers_new (
    id TEXT PRIMARY KEY,
    provider TEXT NOT NULL CHECK (provider IN ('anthropic', 'openai', 'gemini', 'ollama', 'custom')),
    endpoint_url TEXT NOT NULL,
    selected_model TEXT NOT NULL,
    explanation_model TEXT NOT NULL,
    voice_partner_mode TEXT NOT NULL,
    voice_supported INTEGER NOT NULL DEFAULT 0 CHECK (voice_supported IN (0, 1)),
    secret_ref TEXT,
    is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
    last_verified_at INTEGER NOT NULL,
    UNIQUE(provider, endpoint_url)
);

INSERT INTO llm_providers_new (
    id, provider, endpoint_url, selected_model, explanation_model,
    voice_partner_mode, voice_supported, secret_ref, is_default, last_verified_at
)
SELECT
    id, provider, endpoint_url, selected_model, explanation_model,
    voice_partner_mode, voice_supported, secret_ref, is_default, last_verified_at
FROM llm_providers;

DROP TABLE llm_providers;
ALTER TABLE llm_providers_new RENAME TO llm_providers;
