package repositories

import (
	"context"
	"fmt"
	"testing"
	"time"

	"agronode/backend/internal/models"
	"agronode/backend/internal/tenancy"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

func newTestTelemetryDB(t *testing.T) *gorm.DB {
	t.Helper()

	dsn := fmt.Sprintf("file:%s?mode=memory&cache=shared", t.Name())
	db, err := gorm.Open(sqlite.Open(dsn), &gorm.Config{})
	if err != nil {
		t.Fatalf("open sqlite db: %v", err)
	}

	if err := db.Exec(`
		PRAGMA foreign_keys = ON;
	`).Error; err != nil {
		t.Fatalf("enable foreign keys: %v", err)
	}

	if err := db.Exec(`
		CREATE TABLE devices (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			device_id TEXT NOT NULL UNIQUE,
			organization_id INTEGER,
			asset_unit_id INTEGER,
			device_type TEXT NOT NULL DEFAULT 'publisher',
			hardware_id VARCHAR(64),
			status TEXT,
			firmware_version TEXT,
			metadata TEXT,
			tags TEXT,
			desired_state TEXT,
			reported_state TEXT,
			discovered_sensors TEXT,
			api_key_hash TEXT,
			provisioning_token_hash TEXT,
			mqtt_username TEXT,
			mqtt_password_hash TEXT,
			lifecycle_status TEXT NOT NULL DEFAULT 'pending',
			registered_at DATETIME,
			credentials_rotated_at DATETIME,
			last_seen DATETIME,
			created_at DATETIME,
			updated_at DATETIME
		);
	`).Error; err != nil {
		t.Fatalf("create devices table: %v", err)
	}

	if err := db.Exec(`
		CREATE TABLE sensors (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			device_id TEXT NOT NULL,
			sensor_id TEXT NOT NULL,
			created_at DATETIME NOT NULL,
			updated_at DATETIME NOT NULL,
			UNIQUE(device_id, sensor_id),
			FOREIGN KEY(device_id) REFERENCES devices(device_id) ON DELETE CASCADE
		);
	`).Error; err != nil {
		t.Fatalf("create sensors table: %v", err)
	}

	return db
}

func newTestTimescaleDB(t *testing.T) *gorm.DB {
	t.Helper()

	dsn := fmt.Sprintf("file:%s-timescale?mode=memory&cache=shared", t.Name())
	db, err := gorm.Open(sqlite.Open(dsn), &gorm.Config{})
	if err != nil {
		t.Fatalf("open timescale sqlite db: %v", err)
	}

	if err := db.Exec(`CREATE TABLE sensor_series_tables (sensor_id TEXT PRIMARY KEY, table_name TEXT NOT NULL UNIQUE, created_at DATETIME DEFAULT CURRENT_TIMESTAMP)`).Error; err != nil {
		t.Fatalf("create registry: %v", err)
	}

	return db
}

func TestGormTelemetryRepository_PerSensorTables(t *testing.T) {
	relationalDB := newTestTelemetryDB(t)
	timescaleDB := newTestTimescaleDB(t)
	repository := NewGormTelemetryRepository(relationalDB, timescaleDB)
	ctx := context.Background()

	if err := relationalDB.Create(&models.Device{DeviceID: "esp32-lab"}).Error; err != nil {
		t.Fatalf("seed device: %v", err)
	}

	now := time.Now().UTC().Truncate(time.Second)
	for sensorID, value := range map[string]float64{"temperature": 24.5, "humidity": 60, "signal_strength": -70} {
		reading := models.TelemetryReading{DeviceID: "esp32-lab", SensorID: sensorID, Sensors: map[string]float64{sensorID: value}, CreatedAt: now}
		for i := 0; i < 2; i++ { // second save must be idempotent
			if err := repository.Save(ctx, reading); err != nil {
				t.Fatalf("save %s: %v", sensorID, err)
			}
		}
	}

	var tableCount int64
	timescaleDB.Table("sensor_series_tables").Count(&tableCount)
	if tableCount != 3 {
		t.Fatalf("expected 3 sensor tables, got %d", tableCount)
	}

	readings, err := repository.ListByDeviceID(ctx, "esp32-lab")
	if err != nil || len(readings) != 3 {
		t.Fatalf("expected 3 readings, got %d (err %v)", len(readings), err)
	}

	bySensor, err := repository.ListByDeviceIDAndSensorID(ctx, "esp32-lab", "humidity")
	if err != nil || len(bySensor) != 1 || bySensor[0].Humidity != 60 {
		t.Fatalf("unexpected humidity readings %#v (err %v)", bySensor, err)
	}

	latest, err := repository.GetLatestByDeviceID(ctx, "esp32-lab")
	if err != nil {
		t.Fatalf("latest: %v", err)
	}
	if latest.Temperature != 24.5 || latest.Humidity != 60 || latest.Sensors["signal_strength"] != -70 {
		t.Fatalf("unexpected latest reading %#v", latest)
	}

	end := now.Add(-time.Hour)
	ranged, err := repository.ListByDeviceIDWithDateRange(ctx, "esp32-lab", DateRange{EndDate: &end})
	if err != nil || len(ranged) != 0 {
		t.Fatalf("expected empty range, got %d (err %v)", len(ranged), err)
	}

	for minute := 1; minute <= 3; minute++ {
		reading := models.TelemetryReading{DeviceID: "esp32-lab", SensorID: "humidity", Sensors: map[string]float64{"humidity": float64(minute)}, CreatedAt: now.Add(-time.Duration(minute) * time.Minute)}
		if err := repository.Save(ctx, reading); err != nil {
			t.Fatalf("save history: %v", err)
		}
	}
	historyEnd := now.Add(-time.Minute)
	history, err := repository.ListHistory(ctx, "esp32-lab", HistoryFilter{DateRange: DateRange{EndDate: &historyEnd}, SensorID: "humidity", Limit: 2})
	if err != nil || len(history) != 2 || history[0].Humidity != 1 || history[1].Humidity != 2 {
		t.Fatalf("expected the two newest readings in range, got %#v (err %v)", history, err)
	}
	limited, err := repository.ListHistory(ctx, "esp32-lab", HistoryFilter{Limit: 4})
	if err != nil || len(limited) != 4 || limited[3].Humidity != 1 {
		t.Fatalf("limit must apply across sensors, got %#v (err %v)", limited, err)
	}

	if _, err := repository.GetLatestByDeviceID(ctx, "unknown"); err != ErrNotFound {
		t.Fatalf("expected ErrNotFound, got %v", err)
	}
}

func TestGormTelemetryRepository_ListOverview(t *testing.T) {
	relationalDB := newTestTelemetryDB(t)
	repository := NewGormTelemetryRepository(relationalDB, newTestTimescaleDB(t))
	ctx := context.Background()
	if err := relationalDB.Exec(`CREATE TABLE sensor_triggers (id INTEGER PRIMARY KEY AUTOINCREMENT, device_id TEXT NOT NULL, sensor_id TEXT NOT NULL,
		min_value REAL, max_value REAL, target_device_id TEXT, fuzzy_config TEXT, updated_at DATETIME)`).Error; err != nil {
		t.Fatal(err)
	}

	one, two, zone, limit := uint(1), uint(2), uint(5), 30.0
	now := time.Now().UTC().Truncate(time.Second)
	for _, row := range []any{
		&models.Device{DeviceID: "own", OrganizationID: &one, ZoneID: &zone, Status: models.DeviceStatusOnline, Metadata: models.DeviceMetadata{GPS: &models.Position{Lat: 44.1, Lon: 18.2}}},
		&models.Device{DeviceID: "silent", OrganizationID: &one, Status: models.DeviceStatusUnknown},
		&models.Device{DeviceID: "foreign", OrganizationID: &two},
		&models.Sensor{DeviceID: "own", SensorID: "co2", CreatedAt: now, UpdatedAt: now},
		&models.SensorTriggerEntity{DeviceID: "own", SensorID: "temperature", MaxValue: &limit},
		&models.SensorTriggerEntity{DeviceID: "foreign", SensorID: "temperature", MaxValue: &limit},
	} {
		if err := relationalDB.Create(row).Error; err != nil {
			t.Fatal(err)
		}
	}
	// The newest value is saved first, so the order of rows cannot decide.
	for _, reading := range []struct {
		device string
		value  float64
		age    time.Duration
	}{{"own", 31, 0}, {"own", 20, time.Hour}, {"foreign", 99, 0}} {
		if err := repository.Save(ctx, models.TelemetryReading{DeviceID: reading.device, Sensors: map[string]float64{"temperature": reading.value}, CreatedAt: now.Add(-reading.age)}); err != nil {
			t.Fatal(err)
		}
	}

	devices, err := repository.ListOverview(tenancy.WithOrganizationID(ctx, one))
	if err != nil || len(devices) != 2 || devices[0].DeviceID != "own" || devices[1].DeviceID != "silent" {
		t.Fatalf("unexpected devices %+v (%v)", devices, err)
	}
	if devices[0].ZoneID == nil || *devices[0].ZoneID != zone || devices[0].Status != models.DeviceStatusOnline || len(devices[1].Sensors) != 0 {
		t.Fatalf("unexpected device state %+v", devices)
	}
	if devices[0].GPS == nil || devices[0].GPS.Lon != 18.2 || devices[1].GPS != nil {
		t.Fatalf("unexpected positions %+v", devices)
	}
	sensors := devices[0].Sensors
	if len(sensors) != 2 || sensors[0].SensorID != "co2" || sensors[0].Value != nil || sensors[0].At != nil {
		t.Fatalf("a sensor without readings must be listed without a value: %+v", sensors)
	}
	if *sensors[1].Value != 31 || !sensors[1].At.Equal(now) || sensors[1].Min != nil || *sensors[1].Max != limit {
		t.Fatalf("unexpected temperature %+v", sensors[1])
	}

	if all, err := repository.ListOverview(ctx); err != nil || len(all) != 3 {
		t.Fatalf("unscoped overview has %d devices (%v)", len(all), err)
	}
	if none, err := repository.ListOverview(tenancy.WithOrganizationID(ctx, 9)); err != nil || none == nil || len(none) != 0 {
		t.Fatalf("empty overview %v (%v)", none, err)
	}
}
