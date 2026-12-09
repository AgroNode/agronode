package telemetry

import (
	"context"
	"errors"
	"testing"
	"time"

	domaintelemetry "agronode/backend/internal/domain/telemetry"
)

type telemetryRepositoryStub struct {
	saved []domaintelemetry.Reading
	err   error
}

func (stub *telemetryRepositoryStub) SaveTelemetry(_ context.Context, reading domaintelemetry.Reading) error {
	if stub.err != nil {
		return stub.err
	}
	stub.saved = append(stub.saved, reading)
	return nil
}

type sensorCatalogStub struct {
	deviceID string
	sensorID string
	err      error
}

func (stub *sensorCatalogStub) Upsert(_ context.Context, deviceID, sensorID string) error {
	stub.deviceID = deviceID
	stub.sensorID = sensorID
	return stub.err
}

func TestIngestPersistsValidatedTelemetry(t *testing.T) {
	repository := &telemetryRepositoryStub{}
	sensors := &sensorCatalogStub{}
	useCase := NewIngest(repository, sensors)
	reading := domaintelemetry.Reading{
		DeviceID:  "esp32-lab",
		SensorID:  "temperature",
		Sensors:   map[string]float64{"temperature": 24.5},
		CreatedAt: time.Now(),
	}

	if err := useCase.Execute(context.Background(), reading); err != nil {
		t.Fatalf("Execute returned error: %v", err)
	}
	if len(repository.saved) != 1 {
		t.Fatalf("expected one persisted reading, got %d", len(repository.saved))
	}
	if sensors.deviceID != reading.DeviceID || sensors.sensorID != reading.SensorID {
		t.Fatalf("sensor registration received %q/%q", sensors.deviceID, sensors.sensorID)
	}
}

func TestIngestReturnsSensorCatalogFailureWithoutSaving(t *testing.T) {
	repository := &telemetryRepositoryStub{}
	useCase := NewIngest(repository, &sensorCatalogStub{err: errors.New("sensor store unavailable")})
	reading := domaintelemetry.Reading{
		DeviceID:  "esp32-lab",
		SensorID:  "temperature",
		Sensors:   map[string]float64{"temperature": 24.5},
		CreatedAt: time.Now(),
	}

	if err := useCase.Execute(context.Background(), reading); err == nil {
		t.Fatal("expected sensor catalog failure")
	}
	if len(repository.saved) != 0 {
		t.Fatalf("expected no telemetry writes, got %d", len(repository.saved))
	}
}
