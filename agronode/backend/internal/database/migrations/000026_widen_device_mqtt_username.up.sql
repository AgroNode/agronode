-- The MQTT username is the device_id, which is TEXT (up to 255 bytes) for devices from before provisioning.
ALTER TABLE devices
ALTER COLUMN mqtt_username TYPE TEXT;
