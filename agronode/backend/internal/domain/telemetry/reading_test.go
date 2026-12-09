package telemetry

import (
	"errors"
	"testing"
	"time"
)

func TestReadingValidate(t *testing.T) {
	valid := Reading{
		DeviceID:  "esp32-lab",
		SensorID:  "temperature",
		Sensors:   map[string]float64{"temperature": 24.5, "humidity": 60},
		CreatedAt: time.Now(),
	}
	if err := valid.Validate(); err != nil {
		t.Fatalf("valid reading rejected: %v", err)
	}

	invalid := valid
	invalid.Sensors = map[string]float64{"temperature": 151}
	if err := invalid.Validate(); !errors.Is(err, ErrInvalidReading) {
		t.Fatalf("expected ErrInvalidReading, got %v", err)
	}
}
