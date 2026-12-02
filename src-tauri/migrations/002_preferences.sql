-- Bankai SQLite Preferences Schema (v2)
-- Stores singleton local application preferences.

CREATE TABLE IF NOT EXISTS app_preferences (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    theme TEXT NOT NULL DEFAULT 'dark' CHECK (theme IN ('dark', 'light')),
    editor_font_size INTEGER NOT NULL DEFAULT 13 CHECK (editor_font_size >= 10 AND editor_font_size <= 28),
    interface_density TEXT NOT NULL DEFAULT 'comfortable' CHECK (interface_density IN ('comfortable', 'compact')),
    partner_default_mode TEXT NOT NULL DEFAULT 'teach' CHECK (partner_default_mode IN ('teach', 'critical', 'peer')),
    voice_guidance_enabled INTEGER NOT NULL DEFAULT 1 CHECK (voice_guidance_enabled IN (0, 1)),
    mic_off_by_default INTEGER NOT NULL DEFAULT 1 CHECK (mic_off_by_default IN (0, 1)),
    audio_input_device TEXT NOT NULL DEFAULT 'System microphone',
    audio_output_device TEXT NOT NULL DEFAULT 'System speakers',
    push_to_talk_shortcut TEXT NOT NULL DEFAULT 'Hold Space',
    keybindings_json TEXT NOT NULL DEFAULT '{}',
    updated_at INTEGER NOT NULL
);
