-- Manual rollback only. Fails if a device already has a username longer than 64 characters.
ALTER TABLE devices
ALTER COLUMN mqtt_username TYPE VARCHAR(64);
