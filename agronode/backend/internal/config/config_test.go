package config

import (
	"strings"
	"testing"
)

func TestValidate(t *testing.T) {
	for _, key := range []string{"APP_ENV", "SESSION_SECRET", "FRONTEND_LOGIN_PASSWORD", "DB_PASSWORD", "TSDB_PASSWORD", "VERNEMQ_WEBHOOK_ADDR", "MQTT_USERNAME", "MQTT_PASSWORD"} {
		t.Setenv(key, "")
	}

	if err := Load().Validate(); err != nil {
		t.Fatalf("development defaults must be accepted: %v", err)
	}

	t.Setenv("APP_ENV", "production")
	err := Load().Validate()
	if err == nil {
		t.Fatal("production must reject default secrets")
	}
	for _, name := range []string{"SESSION_SECRET", "FRONTEND_LOGIN_PASSWORD", "DB_PASSWORD", "TSDB_PASSWORD"} {
		if !strings.Contains(err.Error(), name) {
			t.Errorf("expected %s in %q", name, err)
		}
	}

	t.Setenv("SESSION_SECRET", strings.Repeat("s", 32))
	t.Setenv("FRONTEND_LOGIN_PASSWORD", "long-private-password")
	t.Setenv("DB_PASSWORD", "db-private")
	t.Setenv("TSDB_PASSWORD", "tsdb-private")
	if err := Load().Validate(); err != nil {
		t.Fatalf("private secrets must be accepted: %v", err)
	}

	t.Setenv("VERNEMQ_WEBHOOK_ADDR", ":9090")
	t.Setenv("MQTT_USERNAME", "agronode-backend")
	t.Setenv("MQTT_PASSWORD", "change-me")
	if err := Load().Validate(); err == nil || !strings.Contains(err.Error(), "MQTT_PASSWORD") {
		t.Fatalf("secure broker must reject a weak backend password, got %v", err)
	}
	t.Setenv("MQTT_PASSWORD", strings.Repeat("m", 16))
	if err := Load().Validate(); err != nil {
		t.Fatalf("private broker password must be accepted: %v", err)
	}
}
