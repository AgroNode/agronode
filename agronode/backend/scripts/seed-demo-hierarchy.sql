\set ON_ERROR_STOP on

BEGIN;

SELECT set_config('agronode.seed_organization_id', :'organization_id', true);

DO $$
DECLARE
    org_id bigint := current_setting('agronode.seed_organization_id')::bigint;
    group_id bigint;
    section_id bigint;
BEGIN
    IF org_id <= 0 OR NOT EXISTS (SELECT 1 FROM organizations WHERE id = org_id) THEN
        RAISE EXCEPTION 'Seed organization % does not exist', org_id;
    END IF;

    INSERT INTO asset_groups (organization_id, name)
    VALUES (org_id, 'Demo Group')
    ON CONFLICT (organization_id, name) DO NOTHING;

    SELECT id INTO STRICT group_id FROM asset_groups
    WHERE organization_id = org_id AND name = 'Demo Group';

    INSERT INTO asset_sections (organization_id, asset_group_id, name)
    VALUES (org_id, group_id, 'Demo Section')
    ON CONFLICT (organization_id, name) DO NOTHING;

    SELECT id INTO section_id FROM asset_sections
    WHERE organization_id = org_id AND name = 'Demo Section'
      AND asset_group_id = group_id;
    IF section_id IS NULL THEN
        RAISE EXCEPTION 'Demo Section exists under a different group';
    END IF;

    IF EXISTS (
        SELECT 1 FROM asset_units
        WHERE asset_section_id = section_id AND name = 'Demo Unit'
          AND organization_id <> org_id
    ) THEN
        RAISE EXCEPTION 'Demo Unit exists under a different organization';
    END IF;

    INSERT INTO asset_units (organization_id, asset_section_id, name)
    VALUES (org_id, section_id, 'Demo Unit')
    ON CONFLICT (asset_section_id, name) DO NOTHING;
END $$;

COMMIT;
