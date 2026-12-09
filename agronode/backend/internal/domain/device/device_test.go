package device

import (
	"errors"
	"testing"
)

func TestNewID(t *testing.T) {
	id, err := NewID("  esp32-lab ")
	if err != nil {
		t.Fatalf("NewID returned error: %v", err)
	}
	if id != "esp32-lab" {
		t.Fatalf("expected trimmed ID, got %q", id)
	}

	if _, err := NewID(" "); !errors.Is(err, ErrInvalidDevice) {
		t.Fatalf("expected ErrInvalidDevice for empty ID, got %v", err)
	}
}

func TestMetadataValidate(t *testing.T) {
	battery := 101.0
	if err := (Metadata{Battery: &battery}).Validate(); !errors.Is(err, ErrInvalidDevice) {
		t.Fatalf("expected ErrInvalidDevice for out-of-range battery, got %v", err)
	}
}
