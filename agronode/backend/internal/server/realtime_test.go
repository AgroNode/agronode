package server

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"agronode/backend/internal/auth"
	"agronode/backend/internal/handlers"
	"agronode/backend/internal/models"
	"agronode/backend/internal/realtime"
	"agronode/backend/internal/repositories"
	"agronode/backend/internal/services"
	"agronode/backend/internal/tenancy"
	"github.com/gin-gonic/gin"
	"github.com/gorilla/websocket"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

const realtimeTestSecret = "realtime-test-secret"

type realtimeTestDevices struct {
	mu     sync.RWMutex
	owners map[string]uint
	fail   bool
}

func (d *realtimeTestDevices) GetDevice(ctx context.Context, id string) (*models.Device, error) {
	d.mu.RLock()
	defer d.mu.RUnlock()
	if d.fail {
		return nil, errors.New("database unavailable")
	}
	owner, exists := d.owners[id]
	if !exists {
		return nil, repositories.ErrDeviceNotFound
	}
	if scope, ok := tenancy.OrganizationIDFromContext(ctx); ok && scope != owner {
		return nil, repositories.ErrDeviceNotFound
	}
	return &models.Device{DeviceID: id, OrganizationID: &owner}, nil
}

type observedHub struct {
	*realtime.Hub
	subscribed chan struct{}
}

func (h *observedHub) Subscribe() chan models.TelemetryReading {
	ch := h.Hub.Subscribe()
	h.subscribed <- struct{}{}
	return ch
}

func (h *observedHub) SubscribeDeviceEvents() chan models.DeviceStatusEvent {
	ch := h.Hub.SubscribeDeviceEvents()
	h.subscribed <- struct{}{}
	return ch
}

// anyAccount accepts every session, for tests whose tokens have no stored account.
type anyAccount struct{ handlers.AdminService }

func (anyAccount) ValidateSubscriberAccess(context.Context) error { return nil }

func realtimeToken(t *testing.T, role string, org uint, expiry time.Time) string {
	t.Helper()
	token, err := auth.SignSessionToken(realtimeTestSecret, auth.SessionClaims{
		Email: "test@example.com", OrganizationID: org, Role: role, ExpiresAt: expiry.Unix(),
	})
	if err != nil {
		t.Fatal(err)
	}
	return token
}

func realtimeServer(t *testing.T) (*httptest.Server, *observedHub, *realtimeTestDevices) {
	t.Helper()
	gin.SetMode(gin.TestMode)
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	hub := &observedHub{Hub: realtime.NewHub(logger), subscribed: make(chan struct{}, 10)}
	devices := &realtimeTestDevices{owners: map[string]uint{"a": 1, "b": 2, "c": 1}}
	router := gin.New()
	router.Use(sessionAuthMiddleware(realtimeTestSecret))
	handlers.RegisterRealtimeRoutes(router, logger, hub, devices, anyAccount{})
	server := httptest.NewServer(router)
	t.Cleanup(server.Close)
	return server, hub, devices
}

func dialRealtime(t *testing.T, server *httptest.Server, hub *observedHub, path, token, scope string) *websocket.Conn {
	t.Helper()
	u, err := url.Parse("ws" + strings.TrimPrefix(server.URL, "http") + path)
	if err != nil {
		t.Fatal(err)
	}
	query := u.Query()
	query.Set("token", token)
	if scope != "" {
		query.Set("organizationId", scope)
	}
	u.RawQuery = query.Encode()
	conn, resp, err := websocket.DefaultDialer.Dial(u.String(), nil)
	if err != nil {
		if resp != nil {
			t.Fatalf("dial failed: %v (status %d)", err, resp.StatusCode)
		}
		t.Fatal(err)
	}
	t.Cleanup(func() { conn.Close() })
	select {
	case <-hub.subscribed:
	case <-time.After(time.Second):
		t.Fatal("subscription not registered")
	}
	return conn
}

func readDeviceID(t *testing.T, conn *websocket.Conn) string {
	t.Helper()
	if err := conn.SetReadDeadline(time.Now().Add(2 * time.Second)); err != nil {
		t.Fatal(err)
	}
	var event struct {
		DeviceID string `json:"deviceId"`
	}
	if err := conn.ReadJSON(&event); err != nil {
		t.Fatal(err)
	}
	return event.DeviceID
}

func TestRealtimeTenantIsolation(t *testing.T) {
	for _, path := range []string{"/ws/telemetry", "/ws/devices"} {
		t.Run(path, func(t *testing.T) {
			server, hub, devices := realtimeServer(t)
			expiry := time.Now().Add(time.Hour)
			a := dialRealtime(t, server, hub, path, realtimeToken(t, models.UserRoleOrganization, 1, expiry), "2")
			b := dialRealtime(t, server, hub, path, realtimeToken(t, models.UserRoleOrganization, 2, expiry), "")
			admin := dialRealtime(t, server, hub, path, realtimeToken(t, models.UserRoleAdmin, 1, expiry), "")
			scopedAdmin := dialRealtime(t, server, hub, path, realtimeToken(t, models.UserRoleAdmin, 1, expiry), "2")

			publish := func(id string) {
				if path == "/ws/telemetry" {
					hub.Publish(models.TelemetryReading{DeviceID: id})
				} else {
					hub.PublishDeviceEvent(models.DeviceStatusEvent{DeviceID: id})
				}
			}
			publish("unknown")
			publish("b")
			publish("a")
			if got := readDeviceID(t, a); got != "a" {
				t.Fatalf("organization 1 got %q", got)
			}
			if got := readDeviceID(t, b); got != "b" {
				t.Fatalf("organization 2 got %q", got)
			}
			for _, expected := range []string{"unknown", "b", "a"} {
				if got := readDeviceID(t, admin); got != expected {
					t.Fatalf("admin got %q, want %q", got, expected)
				}
			}
			if got := readDeviceID(t, scopedAdmin); got != "b" {
				t.Fatalf("scoped admin got %q", got)
			}
			publish("b")
			if got := readDeviceID(t, b); got != "b" {
				t.Fatalf("organization 2 barrier got %q", got)
			}
			devices.mu.Lock()
			devices.owners["a"] = 2
			devices.mu.Unlock()
			publish("a")
			if got := readDeviceID(t, b); got != "a" {
				t.Fatalf("new owner got %q", got)
			}
			publish("c")
			if got := readDeviceID(t, a); got != "c" {
				t.Fatalf("former owner received %q after transfer", got)
			}
		})
	}
}

func TestRealtimeRejectsInvalidAuthAndScope(t *testing.T) {
	server, _, _ := realtimeServer(t)
	for _, tc := range []struct {
		name, token, scope string
		status             int
	}{
		{"missing token", "", "", http.StatusUnauthorized},
		{"invalid token", "invalid", "", http.StatusUnauthorized},
		{"expired token", realtimeToken(t, models.UserRoleOrganization, 1, time.Now().Add(-time.Minute)), "", http.StatusUnauthorized},
		{"bad admin scope", realtimeToken(t, models.UserRoleAdmin, 1, time.Now().Add(time.Hour)), "bad", http.StatusBadRequest},
	} {
		t.Run(tc.name, func(t *testing.T) {
			u := fmt.Sprintf("ws%s/ws/telemetry?token=%s&organizationId=%s", strings.TrimPrefix(server.URL, "http"), url.QueryEscape(tc.token), url.QueryEscape(tc.scope))
			conn, resp, err := websocket.DefaultDialer.Dial(u, nil)
			if conn != nil {
				conn.Close()
			}
			if err == nil || resp == nil || resp.StatusCode != tc.status {
				t.Fatalf("expected status %d, got response %#v, error %v", tc.status, resp, err)
			}
			resp.Body.Close()
		})
	}
}

func TestRealtimeClosesOnAuthorizationErrorAndExpiry(t *testing.T) {
	for _, path := range []string{"/ws/telemetry", "/ws/devices"} {
		for _, reason := range []string{"authorization error", "expiry"} {
			t.Run(path+"/"+reason, func(t *testing.T) {
				server, hub, devices := realtimeServer(t)
				expiry := time.Now().Add(time.Hour)
				if reason == "expiry" {
					expiry = time.Now().Add(time.Second)
				}
				conn := dialRealtime(t, server, hub, path, realtimeToken(t, models.UserRoleOrganization, 1, expiry), "")
				if reason == "authorization error" {
					devices.mu.Lock()
					devices.fail = true
					devices.mu.Unlock()
					if path == "/ws/telemetry" {
						hub.Publish(models.TelemetryReading{DeviceID: "a"})
					} else {
						hub.PublishDeviceEvent(models.DeviceStatusEvent{DeviceID: "a"})
					}
				}
				conn.SetReadDeadline(time.Now().Add(4 * time.Second))
				_, _, err := conn.ReadMessage()
				if err == nil {
					t.Fatal("expected connection to close without delivering data")
				}
				if netErr, ok := err.(interface{ Timeout() bool }); ok && netErr.Timeout() {
					t.Fatalf("connection did not close: %v", err)
				}
			})
		}
	}
}

func TestRealtimeWithGormDeviceOwnership(t *testing.T) {
	gin.SetMode(gin.TestMode)
	db, err := gorm.Open(sqlite.Open("file:realtime-test?mode=memory&cache=shared"), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	sqlDB, err := db.DB()
	if err != nil {
		t.Fatal(err)
	}
	defer sqlDB.Close()
	if err := db.Exec("CREATE TABLE devices (id INTEGER PRIMARY KEY, device_id TEXT NOT NULL UNIQUE, organization_id INTEGER)").Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Exec("INSERT INTO devices (device_id, organization_id) VALUES (?, ?), (?, ?), (?, NULL)", "one", 1, "two", 2, "unassigned").Error; err != nil {
		t.Fatal(err)
	}
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	hub := &observedHub{Hub: realtime.NewHub(logger), subscribed: make(chan struct{}, 1)}
	router := gin.New()
	router.Use(sessionAuthMiddleware(realtimeTestSecret))
	handlers.RegisterRealtimeRoutes(router, logger, hub, services.NewDeviceService(repositories.NewGormDeviceRepository(db), logger), anyAccount{})
	server := httptest.NewServer(router)
	defer server.Close()
	conn := dialRealtime(t, server, hub, "/ws/telemetry", realtimeToken(t, models.UserRoleOrganization, 1, time.Now().Add(time.Hour)), "")
	for _, id := range []string{"unassigned", "two", "one"} {
		hub.Publish(models.TelemetryReading{DeviceID: id})
	}
	if got := readDeviceID(t, conn); got != "one" {
		t.Fatalf("got %q, want own device", got)
	}
}

func TestRequestLoggerRedactsToken(t *testing.T) {
	var logs bytes.Buffer
	logger := slog.New(slog.NewTextHandler(&logs, nil))
	router := gin.New()
	router.Use(requestLoggerMiddleware(logger))
	router.GET("/ws/telemetry", func(c *gin.Context) { c.Status(http.StatusOK) })
	req := httptest.NewRequest(http.MethodGet, "/ws/telemetry?token=secret-value&organizationId=42", nil)
	router.ServeHTTP(httptest.NewRecorder(), req)
	if strings.Contains(logs.String(), "secret-value") || !strings.Contains(logs.String(), "organizationId=42") {
		t.Fatalf("unexpected request log: %s", logs.String())
	}
}

type revocableAccount struct {
	handlers.AdminService
	revoked atomic.Bool
}

func (account *revocableAccount) ValidateSubscriberAccess(context.Context) error {
	if account.revoked.Load() {
		return services.ErrSessionRevoked
	}
	return nil
}

func TestRealtimeClosesWhenAccountIsRevoked(t *testing.T) {
	gin.SetMode(gin.TestMode)
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	hub := &observedHub{Hub: realtime.NewHub(logger), subscribed: make(chan struct{}, 10)}
	account := &revocableAccount{}
	router := gin.New()
	router.Use(sessionAuthMiddleware(realtimeTestSecret))
	handlers.RegisterRealtimeRoutes(router, logger, hub, &realtimeTestDevices{owners: map[string]uint{"a": 1}}, account)
	server := httptest.NewServer(router)
	t.Cleanup(server.Close)

	conn := dialRealtime(t, server, hub, "/ws/telemetry", realtimeToken(t, models.UserRoleOrganization, 1, time.Now().Add(time.Hour)), "")
	hub.Publish(models.TelemetryReading{DeviceID: "a"})
	if got := readDeviceID(t, conn); got != "a" {
		t.Fatalf("got %q before revocation", got)
	}

	account.revoked.Store(true)
	hub.Publish(models.TelemetryReading{DeviceID: "a"})
	if err := conn.SetReadDeadline(time.Now().Add(2 * time.Second)); err != nil {
		t.Fatal(err)
	}
	_, message, err := conn.ReadMessage()
	var netErr net.Error
	if err == nil || (errors.As(err, &netErr) && netErr.Timeout()) {
		t.Fatalf("socket stayed open after revocation: %s, %v", message, err)
	}
}
