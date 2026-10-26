package server

import (
	"context"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	domaintrigger "agronode/backend/internal/domain/trigger"
	"agronode/backend/internal/handlers"
	"agronode/backend/internal/models"
	"agronode/backend/internal/realtime"
	"agronode/backend/internal/repositories"
	"agronode/backend/internal/services"
	"github.com/gin-gonic/gin"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

const (
	foreignHardwareID = "AABBCCDDEE01"
	otherHardwareID   = "AABBCCDDEE02"
)

type recordingPublisher struct {
	commands []domaintrigger.ActivationCommand
}

func (publisher *recordingPublisher) PublishActivationCommand(_ context.Context, command domaintrigger.ActivationCommand) error {
	publisher.commands = append(publisher.commands, command)
	return nil
}

type isolationFixture struct {
	db        *gorm.DB
	router    *gin.Engine
	publisher *recordingPublisher
}

// newIsolationFixture wires the real router, services and repositories. The
// devices "own" and "own-pump" belong to organization 1, "foreign" to
// organization 2 and "unowned" to none.
func newIsolationFixture(t *testing.T) *isolationFixture {
	t.Helper()
	gin.SetMode(gin.TestMode)

	db, err := gorm.Open(sqlite.Open(fmt.Sprintf("file:%s?mode=memory&cache=shared", t.Name())), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	sqlDB, err := db.DB()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { sqlDB.Close() })

	for _, statement := range []string{
		`CREATE TABLE devices (
			id INTEGER PRIMARY KEY AUTOINCREMENT, device_id TEXT NOT NULL UNIQUE, hardware_id TEXT UNIQUE, organization_id INTEGER,
			asset_unit_id INTEGER, device_type TEXT NOT NULL DEFAULT 'publisher', status TEXT, firmware_version TEXT,
			metadata TEXT, tags TEXT, desired_state TEXT, reported_state TEXT, discovered_sensors TEXT,
			api_key_hash TEXT, provisioning_token_hash TEXT, mqtt_username TEXT, mqtt_password_hash TEXT,
			lifecycle_status TEXT, registered_at DATETIME, credentials_rotated_at DATETIME, last_seen DATETIME, created_at DATETIME, updated_at DATETIME)`,
		`CREATE TABLE sensors (
			id INTEGER PRIMARY KEY AUTOINCREMENT, device_id TEXT NOT NULL, sensor_id TEXT NOT NULL,
			created_at DATETIME, updated_at DATETIME, UNIQUE(device_id, sensor_id))`,
		`CREATE TABLE sensor_triggers (
			id INTEGER PRIMARY KEY AUTOINCREMENT, device_id TEXT NOT NULL, sensor_id TEXT NOT NULL,
			min_value REAL, max_value REAL, target_device_id TEXT, fuzzy_config TEXT, updated_at DATETIME,
			UNIQUE(device_id, sensor_id))`,
	} {
		if err := db.Exec(statement).Error; err != nil {
			t.Fatal(err)
		}
	}

	one, two := uint(1), uint(2)
	for id, organization := range map[string]*uint{"own": &one, "own-pump": &one, "foreign": &two, "unowned": nil} {
		device := models.Device{DeviceID: id, OrganizationID: organization, DeviceType: "publisher", FirmwareVersion: "1.0.0", Tags: []string{"original"}}
		if id == "foreign" {
			hardwareID := foreignHardwareID
			device.HardwareID = &hardwareID
		}
		if err := db.Create(&device).Error; err != nil {
			t.Fatal(err)
		}
	}

	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	publisher := &recordingPublisher{}
	devices := repositories.NewGormDeviceRepository(db)
	telemetry := services.NewTelemetryService(nil, logger)
	telemetry.SetTriggerRepository(repositories.NewGormTriggerRepository(db))
	telemetry.SetSensorRepository(repositories.NewGormSensorRepository(db))
	telemetry.SetDeviceLookup(devices)

	return &isolationFixture{
		db:        db,
		publisher: publisher,
		router: NewRouter(logger, realtimeTestSecret, nil, telemetry,
			services.NewDeviceStreamControlService(logger, publisher, devices), telemetry,
			services.NewDeviceService(devices, logger), nil, realtime.NewHub(logger), nil,
			services.NewDeviceProvisioningService(repositories.NewGormProvisioningRepository(db), logger), handlers.ProvisioningOptions{}),
	}
}

func (fixture *isolationFixture) request(t *testing.T, role, scope, method, path, body string) int {
	t.Helper()
	request := httptest.NewRequest(method, path, strings.NewReader(body))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Authorization", "Bearer "+realtimeToken(t, role, 1, time.Now().Add(time.Hour)))
	if scope != "" {
		request.Header.Set("X-Organization-ID", scope)
	}
	recorder := httptest.NewRecorder()
	fixture.router.ServeHTTP(recorder, request)
	return recorder.Code
}

func (fixture *isolationFixture) count(t *testing.T, table string) int64 {
	t.Helper()
	var count int64
	if err := fixture.db.Table(table).Count(&count).Error; err != nil {
		t.Fatal(err)
	}
	return count
}

func (fixture *isolationFixture) device(t *testing.T, id string) models.Device {
	t.Helper()
	var device models.Device
	if err := fixture.db.Where("device_id = ?", id).First(&device).Error; err != nil {
		t.Fatal(err)
	}
	return device
}

func TestStreamControlTenantIsolation(t *testing.T) {
	for _, tc := range []struct {
		name, role, scope, device string
		status                    int
	}{
		{"foreign organization", models.UserRoleOrganization, "", "foreign", http.StatusNotFound},
		{"foreign organization with spoofed scope", models.UserRoleOrganization, "2", "foreign", http.StatusNotFound},
		{"unowned device", models.UserRoleOrganization, "", "unowned", http.StatusNotFound},
		{"owner", models.UserRoleOrganization, "", "own", http.StatusOK},
		{"admin", models.UserRoleAdmin, "", "foreign", http.StatusOK},
		{"admin scoped to owner", models.UserRoleAdmin, "2", "foreign", http.StatusOK},
		{"admin scoped to another organization", models.UserRoleAdmin, "1", "foreign", http.StatusNotFound},
	} {
		for _, action := range []string{"pause", "resume"} {
			t.Run(tc.name+"/"+action, func(t *testing.T) {
				fixture := newIsolationFixture(t)
				status := fixture.request(t, tc.role, tc.scope, http.MethodPost, "/api/devices/"+tc.device+"/stream-control", `{"action":"`+action+`"}`)
				if status != tc.status {
					t.Fatalf("status %d, want %d", status, tc.status)
				}

				published := 0
				if tc.status == http.StatusOK {
					published = 1
				}
				if len(fixture.publisher.commands) != published {
					t.Fatalf("published %d commands, want %d", len(fixture.publisher.commands), published)
				}
			})
		}
	}
}

func TestSetTriggerTenantIsolation(t *testing.T) {
	for _, tc := range []struct {
		name, role, scope, source, target string
		status                            int
	}{
		{"foreign source", models.UserRoleOrganization, "", "foreign", "", http.StatusNotFound},
		{"foreign source with own target", models.UserRoleOrganization, "", "foreign", "own", http.StatusNotFound},
		{"foreign target", models.UserRoleOrganization, "", "own", "foreign", http.StatusNotFound},
		{"foreign target with whitespace", models.UserRoleOrganization, "", "own", " foreign ", http.StatusNotFound},
		{"unowned target", models.UserRoleOrganization, "", "own", "unowned", http.StatusNotFound},
		{"owner", models.UserRoleOrganization, "", "own", "", http.StatusOK},
		{"owner with own target", models.UserRoleOrganization, "", "own", "own-pump", http.StatusOK},
		{"admin", models.UserRoleAdmin, "", "own", "foreign", http.StatusOK},
		{"admin scoped to source organization", models.UserRoleAdmin, "1", "own", "foreign", http.StatusNotFound},
	} {
		t.Run(tc.name, func(t *testing.T) {
			fixture := newIsolationFixture(t)
			body := fmt.Sprintf(`{"max":700,"targetDeviceId":%q}`, tc.target)
			status := fixture.request(t, tc.role, tc.scope, http.MethodPut, "/api/triggers/"+tc.source+"/co2", body)
			if status != tc.status {
				t.Fatalf("status %d, want %d", status, tc.status)
			}

			stored := int64(0)
			if tc.status == http.StatusOK {
				stored = 1
			}
			for _, table := range []string{"sensors", "sensor_triggers"} {
				if got := fixture.count(t, table); got != stored {
					t.Fatalf("%s has %d rows, want %d", table, got, stored)
				}
			}
		})
	}
}

func TestRegisterDeviceTenantIsolation(t *testing.T) {
	for _, tc := range []struct {
		name, role, scope, device, hardwareID string
		status                                int
		owner                                 uint
	}{
		{"foreign organization", models.UserRoleOrganization, "", "foreign", foreignHardwareID, http.StatusNotFound, 2},
		{"foreign organization with different hardware id", models.UserRoleOrganization, "", "foreign", otherHardwareID, http.StatusNotFound, 2},
		{"owner", models.UserRoleOrganization, "", "own", otherHardwareID, http.StatusOK, 1},
		{"unowned device is claimed", models.UserRoleOrganization, "", "unowned", otherHardwareID, http.StatusOK, 1},
		{"admin", models.UserRoleAdmin, "", "foreign", foreignHardwareID, http.StatusOK, 2},
		{"admin scoped to another organization", models.UserRoleAdmin, "1", "foreign", foreignHardwareID, http.StatusNotFound, 2},
	} {
		t.Run(tc.name, func(t *testing.T) {
			fixture := newIsolationFixture(t)
			body := fmt.Sprintf(`{"deviceId":%q,"hardwareId":%q,"firmwareVersion":"6.6.6","tags":["changed"]}`, tc.device, tc.hardwareID)
			status := fixture.request(t, tc.role, tc.scope, http.MethodPost, "/api/devices/register", body)
			if status != tc.status {
				t.Fatalf("status %d, want %d", status, tc.status)
			}

			firmware, tag := "1.0.0", "original"
			if tc.status == http.StatusOK {
				firmware, tag = "6.6.6", "changed"
			}
			device := fixture.device(t, tc.device)
			if device.FirmwareVersion != firmware || len(device.Tags) != 1 || device.Tags[0] != tag {
				t.Fatalf("firmware %q tags %v, want %q [%s]", device.FirmwareVersion, device.Tags, firmware, tag)
			}
			if device.OrganizationID == nil || *device.OrganizationID != tc.owner {
				t.Fatalf("organization %v, want %d", device.OrganizationID, tc.owner)
			}
		})
	}
}
