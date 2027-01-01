package telemetry

import (
	"errors"
	"fmt"
	"strings"
	"time"
)

var ErrInvalidReading = errors.New("telemetry validation failed")

type DeviceMetadata struct {
	Firmware string
	IP       string
	RSSI     int
	Uptime   uint64
	GPS      *Position
}

// Position is a place on the map in degrees (WGS 84).
type Position struct {
	Lat float64
	Lon float64
}

// IsValid also refuses 0,0, which GPS modules report while they have no fix.
func (position Position) IsValid() bool {
	return position.Lat >= -90 && position.Lat <= 90 && position.Lon >= -180 && position.Lon <= 180 &&
		(position.Lat != 0 || position.Lon != 0)
}

type Reading struct {
	DeviceID  string
	SensorID  string
	Sensors   map[string]float64
	CreatedAt time.Time
	Meta      *DeviceMetadata
}

func (reading Reading) Validate() error {
	if strings.TrimSpace(reading.DeviceID) == "" {
		return fmt.Errorf("%w: device id is required", ErrInvalidReading)
	}
	if reading.CreatedAt.IsZero() {
		return fmt.Errorf("%w: createdAt is required", ErrInvalidReading)
	}
	if len(reading.Sensors) == 0 {
		return fmt.Errorf("%w: at least one sensor value is required", ErrInvalidReading)
	}
	if temperature, ok := reading.Sensors["temperature"]; ok && (temperature < -100 || temperature > 150) {
		return fmt.Errorf("%w: temperature is out of range", ErrInvalidReading)
	}
	if humidity, ok := reading.Sensors["humidity"]; ok && (humidity < 0 || humidity > 100) {
		return fmt.Errorf("%w: humidity is out of range", ErrInvalidReading)
	}

	return nil
}
