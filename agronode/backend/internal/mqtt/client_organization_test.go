package mqtt

import (
	"fmt"
	"testing"

	"agronode/backend/internal/models"
	"agronode/backend/internal/repositories"
	"agronode/backend/internal/services"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

// Uses the real device service so that its organization check is exercised.
func TestHandleMessage_DefaultOrganization(t *testing.T) {
	one, two := uint(1), uint(2)

	for _, tc := range []struct {
		name     string
		existing *models.Device
		owner    uint
	}{
		{"device of another organization keeps its owner", &models.Device{DeviceID: "node", OrganizationID: &two}, 2},
		{"device of the default organization", &models.Device{DeviceID: "node", OrganizationID: &one}, 1},
		{"unowned device is claimed", &models.Device{DeviceID: "node"}, 1},
		{"new device is created", nil, 1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			db, err := gorm.Open(sqlite.Open(fmt.Sprintf("file:%s?mode=memory&cache=shared", t.Name())), &gorm.Config{})
			if err != nil {
				t.Fatal(err)
			}
			sqlDB, err := db.DB()
			if err != nil {
				t.Fatal(err)
			}
			t.Cleanup(func() { sqlDB.Close() })
			if err := db.Exec(`CREATE TABLE devices (
				id INTEGER PRIMARY KEY AUTOINCREMENT, device_id TEXT NOT NULL UNIQUE, hardware_id TEXT UNIQUE, organization_id INTEGER,
				asset_unit_id INTEGER, device_type TEXT NOT NULL DEFAULT 'publisher', status TEXT, firmware_version TEXT,
				metadata TEXT, tags TEXT, desired_state TEXT, reported_state TEXT, discovered_sensors TEXT,
				api_key_hash TEXT, provisioning_token_hash TEXT, mqtt_username TEXT, mqtt_password_hash TEXT,
			lifecycle_status TEXT, registered_at DATETIME, credentials_rotated_at DATETIME, last_seen DATETIME, created_at DATETIME, updated_at DATETIME)`).Error; err != nil {
				t.Fatal(err)
			}
			if tc.existing != nil {
				if err := db.Create(tc.existing).Error; err != nil {
					t.Fatal(err)
				}
			}

			consumer := &telemetryConsumerStub{}
			client := NewClient("", "", "", testLogger(), consumer)
			client.SetDeviceRegistrar(services.NewDeviceService(repositories.NewGormDeviceRepository(db), nil))
			client.SetDefaultOrganizationID(1)

			client.handleMessage(nil, testMessage{topic: "agronode/node/telemetry", payload: []byte(`{"sensors":{"co2":420}}`)})
			if consumer.handled != 1 || consumer.last.DeviceID != "node" {
				t.Fatalf("telemetry not forwarded: %d messages, last %+v", consumer.handled, consumer.last)
			}

			client.handleMessage(nil, testMessage{topic: "agronode/node/register", payload: []byte(`{"firmware":"2.0.0"}`)})
			var device models.Device
			if err := db.Where("device_id = ?", "node").First(&device).Error; err != nil {
				t.Fatal(err)
			}
			if device.FirmwareVersion != "2.0.0" {
				t.Fatalf("firmware %q, want the version reported by the device", device.FirmwareVersion)
			}
			if device.OrganizationID == nil || *device.OrganizationID != tc.owner {
				t.Fatalf("organization %v, want %d", device.OrganizationID, tc.owner)
			}
		})
	}
}
