package trigger

import (
	"errors"
	"testing"
)

func TestValidateThresholds(t *testing.T) {
	minimum, maximum := 10.0, 10.0
	if err := ValidateThresholds(&minimum, &maximum); !errors.Is(err, ErrInvalidThresholds) {
		t.Fatalf("expected ErrInvalidThresholds, got %v", err)
	}
}
