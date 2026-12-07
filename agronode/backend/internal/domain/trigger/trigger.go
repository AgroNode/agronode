package trigger

import (
	"errors"
	"fmt"
)

var ErrInvalidThresholds = errors.New("invalid trigger thresholds")

func ValidateThresholds(minimum, maximum *float64) error {
	if minimum != nil && maximum != nil && *minimum >= *maximum {
		return fmt.Errorf("%w: min threshold must be lower than max threshold", ErrInvalidThresholds)
	}

	return nil
}

type ActivationCommand struct {
	DeviceID  string
	Trigger   string
	Sensor    string
	LimitType string
	Value     float64
	Threshold float64
	Activated bool
	Timestamp int64
}
