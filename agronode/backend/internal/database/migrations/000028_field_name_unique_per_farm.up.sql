-- Two farms of one organization may both have a "Greenhouse 1".
ALTER TABLE asset_sections DROP CONSTRAINT IF EXISTS uq_fields_org_name;
ALTER TABLE asset_sections DROP CONSTRAINT IF EXISTS uq_asset_sections_org_name;
ALTER TABLE asset_sections DROP CONSTRAINT IF EXISTS uq_asset_sections_asset_group_name;
ALTER TABLE asset_sections ADD CONSTRAINT uq_asset_sections_asset_group_name UNIQUE (asset_group_id, name);
