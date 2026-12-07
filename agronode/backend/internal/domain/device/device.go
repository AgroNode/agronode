package device

import (
	"errors"
	"fmt"
	"strings"
)

var ErrInvalidDevice = errors.New("device validation failed")

type ID string

func NewID(value string) (ID, error) {
	value = strings.TrimSpace(value)
	if value == "" {
		return "", fmt.Errorf("%w: deviceId is required", ErrInvalidDevice)
	}
	if len(value) > 255 {
		return "", fmt.Errorf("%w: deviceId too long", ErrInvalidDevice)
	}

	return ID(value), nil
}

type Type string

const (
	TypeUnknown   Type = "unknown"
	TypePublisher Type = "publisher"
	TypeReceiver  Type = "receiver"
)

func NormalizeType(value string) Type {
	switch strings.ToLower(strings.TrimSpace(value)) {
	case string(TypeUnknown):
		return TypeUnknown
	case string(TypeReceiver):
		return TypeReceiver
	default:
		return TypePublisher
	}
}

type Metadata struct {
	Battery        *float64
	SignalStrength *float64
	Hardware       map[string]string
}

func (metadata Metadata) Validate() error {
	if metadata.Battery != nil && (*metadata.Battery < 0 || *metadata.Battery > 100) {
		return fmt.Errorf("%w: battery must be between 0 and 100", ErrInvalidDevice)
	}
	if metadata.SignalStrength != nil && (*metadata.SignalStrength < -200 || *metadata.SignalStrength > 0) {
		return fmt.Errorf("%w: signalStrength must be between -200 and 0", ErrInvalidDevice)
	}

	return nil
}
