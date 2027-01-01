-- Corners of the zone on the map: [[lat, lon], ...]. NULL until it is drawn.
ALTER TABLE asset_units ADD COLUMN IF NOT EXISTS boundary JSONB;
