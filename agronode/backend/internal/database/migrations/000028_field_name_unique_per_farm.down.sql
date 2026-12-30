-- Fails while two farms of one organization have fields with the same name; rename those first.
ALTER TABLE asset_sections DROP CONSTRAINT IF EXISTS uq_asset_sections_asset_group_name;
ALTER TABLE asset_sections ADD CONSTRAINT uq_asset_sections_org_name UNIQUE (organization_id, name);
