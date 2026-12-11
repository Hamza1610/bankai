-- Bankai SQLite Migration (v4)
-- Stores split panel pixel widths/heights per workspace in workspace_layout.

ALTER TABLE workspace_layout ADD COLUMN sidebar_width_px INTEGER;
ALTER TABLE workspace_layout ADD COLUMN ai_panel_width_px INTEGER;
ALTER TABLE workspace_layout ADD COLUMN bottom_panel_height_px INTEGER;
