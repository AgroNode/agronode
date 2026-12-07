package timescale

import (
	"context"
	"errors"
	"testing"
	"time"

	domaintelemetry "agronode/backend/internal/domain/telemetry"
	"agronode/backend/internal/models"
)

type telemetryStorageStub struct {
	reading models.TelemetryReading
	err     error
}

func (stub *telemetryStorageStub) Save(_ context.Context, reading models.TelemetryReading) error {
	stub.reading = reading
	return stub.err
}

func TestTelemetryRepositoryMapsDomainReading(t *testing.T) {
	storage := &telemetryStorageStub{}
	repository := NewTelemetryRepository(storage)
	reading := domaintelemetry.Reading{
		DeviceID:  "esp32-lab",
		SensorID:  "temperature",
		Sensors:   map[string]float64{"temperature": 24.5},
		CreatedAt: time.Now().UTC(),
		Meta:      &domaintelemetry.DeviceMetadata{Firmware: "1.2.3", RSSI: -65},
	}

	if err := repository.SaveTelemetry(context.Background(), reading); err != nil {
		t.Fatalf("SaveTelemetry returned error: %v", err)
	}
	if storage.reading.DeviceID != reading.DeviceID || storage.reading.SensorID != reading.SensorID {
		t.Fatalf("unexpected persistence identity: %q/%q", storage.reading.DeviceID, storage.reading.SensorID)
	}
	if storage.reading.Meta == nil || storage.reading.Meta.Firmware != "1.2.3" || storage.reading.Meta.RSSI != -65 {
		t.Fatalf("telemetry metadata was not mapped: %#v", storage.reading.Meta)
	}
}

func TestTelemetryRepositoryReturnsStorageError(t *testing.T) {
	want := errors.New("storage unavailable")
	repository := NewTelemetryRepository(&telemetryStorageStub{err: want})

	err := repository.SaveTelemetry(context.Background(), domaintelemetry.Reading{})
	if !errors.Is(err, want) {
		t.Fatalf("expected storage error %v, got %v", want, err)
	}
}
