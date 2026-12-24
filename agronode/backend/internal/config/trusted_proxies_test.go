package config

import "testing"

func TestParseTrustedProxies(t *testing.T) {
	for input, want := range map[string]int{"": 0, " , ": 0, "10.0.0.0/8, 192.168.1.5": 2, "::1": 1} {
		got, err := (Config{TrustedProxies: input}).ParseTrustedProxies()
		if err != nil || len(got) != want {
			t.Errorf("%q: got %v, %v; want %d entries", input, got, err, want)
		}
	}
	if _, err := (Config{TrustedProxies: "traefik"}).ParseTrustedProxies(); err == nil {
		t.Error("a host name must be rejected")
	}
}
