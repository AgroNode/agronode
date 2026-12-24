package handlers

import (
	"bytes"
	"context"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"strings"
	"testing"
	"time"

	"agronode/backend/internal/models"
	"agronode/backend/internal/repositories"
	"agronode/backend/internal/services"
	"github.com/gin-gonic/gin"
)

type fakeProvisioningService struct {
	registerErr error
	calls       int
	issuedTTLs  []time.Duration
}

func (fake *fakeProvisioningService) IssueToken(_ context.Context, _ uint, _ *uint, ttl time.Duration, _ string) (*services.IssuedProvisioningToken, error) {
	fake.issuedTTLs = append(fake.issuedTTLs, ttl)
	return &services.IssuedProvisioningToken{Token: "agp_x", ExpiresAt: time.Now()}, nil
}

func (fake *fakeProvisioningService) Register(_ context.Context, hardwareID string, _ string) (*services.DeviceRegistration, error) {
	fake.calls++
	if fake.registerErr != nil {
		return nil, fake.registerErr
	}
	org := uint(4)
	return &services.DeviceRegistration{
		Device:       &models.Device{DeviceID: "dev-uuid", HardwareID: &hardwareID, OrganizationID: &org},
		MQTTUsername: "dev-uuid",
		MQTTPassword: "s3cret-password",
	}, nil
}

func (fake *fakeProvisioningService) RotateCredentials(context.Context, string) (*services.DeviceRegistration, error) {
	return nil, repositories.ErrDeviceNotFound
}

func (fake *fakeProvisioningService) SetLifecycleStatus(context.Context, string, string) error {
	return nil
}

func newRegisterRouter(fake *fakeProvisioningService, options ProvisioningOptions) *gin.Engine {
	gin.SetMode(gin.TestMode)
	router := gin.New()
	RegisterPublicProvisioningRoutes(router, slog.New(slog.NewTextHandler(io.Discard, nil)), fake, options)
	return router
}

func postRegister(router *gin.Engine, body string, headers map[string]string) *httptest.ResponseRecorder {
	request := httptest.NewRequest(http.MethodPost, "/api/v1/devices/register", bytes.NewBufferString(body))
	request.Header.Set("Content-Type", "application/json")
	for key, value := range headers {
		request.Header.Set(key, value)
	}
	recorder := httptest.NewRecorder()
	router.ServeHTTP(recorder, request)
	return recorder
}

const validRegisterBody = `{"hardwareId":"AA:BB:CC:DD:EE:FF","provisioningToken":"agp_token"}`

func TestRegisterEndpointReturnsCredentialsOnce(t *testing.T) {
	router := newRegisterRouter(&fakeProvisioningService{}, ProvisioningOptions{})
	recorder := postRegister(router, validRegisterBody, nil)

	if recorder.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d: %s", recorder.Code, recorder.Body.String())
	}
	if !strings.Contains(recorder.Body.String(), `"password":"s3cret-password"`) || recorder.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("expected credentials with no-store, got %s / %v", recorder.Body.String(), recorder.Header())
	}
}

func TestRegisterEndpointErrorMapping(t *testing.T) {
	cases := map[string]struct {
		err  error
		body string
		want int
	}{
		"invalid token":      {repositories.ErrProvisioningTokenInvalid, validRegisterBody, http.StatusUnauthorized},
		"duplicate hardware": {repositories.ErrDuplicateHardwareID, validRegisterBody, http.StatusConflict},
		"validation":         {errors.Join(services.ErrDeviceValidation, errors.New("bad")), validRegisterBody, http.StatusBadRequest},
		"internal":           {errors.New("db down"), validRegisterBody, http.StatusInternalServerError},
		"missing fields":     {nil, `{"hardwareId":"AA"}`, http.StatusBadRequest},
	}
	for name, testCase := range cases {
		recorder := postRegister(newRegisterRouter(&fakeProvisioningService{registerErr: testCase.err}, ProvisioningOptions{}), testCase.body, nil)
		if recorder.Code != testCase.want {
			t.Errorf("%s: expected %d, got %d (%s)", name, testCase.want, recorder.Code, recorder.Body.String())
		}
		if strings.Contains(recorder.Body.String(), "password") {
			t.Errorf("%s: error responses must never carry credentials", name)
		}
	}
}

func TestRegisterEndpointLimitsBodySize(t *testing.T) {
	fake := &fakeProvisioningService{}
	body := `{"hardwareId":"` + strings.Repeat("A", maxRegisterBodyBytes) + `","provisioningToken":"agp_token"}`
	recorder := postRegister(newRegisterRouter(fake, ProvisioningOptions{}), body, nil)
	if recorder.Code != http.StatusRequestEntityTooLarge || fake.calls != 0 {
		t.Fatalf("expected 413 before reaching the service, got %d", recorder.Code)
	}
}

func TestIssueTokenValidatesTTL(t *testing.T) {
	gin.SetMode(gin.TestMode)
	fake := &fakeProvisioningService{}
	router := gin.New()
	RegisterProvisioningAdminRoutes(router.Group("/api"), slog.New(slog.NewTextHandler(io.Discard, nil)), fake)

	// 5124096 hours overflows time.Duration to about 25 minutes.
	for ttl, want := range map[string]int{"0": 201, "168": 201, "169": 400, "-1": 400, "5124096": 400} {
		request := httptest.NewRequest(http.MethodPost, "/api/devices/provisioning-tokens", strings.NewReader(`{"organizationId":1,"ttlHours":`+ttl+`}`))
		recorder := httptest.NewRecorder()
		router.ServeHTTP(recorder, request)
		if recorder.Code != want {
			t.Errorf("ttlHours %s: expected %d, got %d (%s)", ttl, want, recorder.Code, recorder.Body.String())
		}
	}
	if len(fake.issuedTTLs) != 2 {
		t.Errorf("rejected requests must not reach the service, got %v", fake.issuedTTLs)
	}
}

func TestRegisterEndpointRequiresHTTPS(t *testing.T) {
	fake := &fakeProvisioningService{}
	// httptest requests come from 192.0.2.1.
	router := newRegisterRouter(fake, ProvisioningOptions{RequireHTTPS: true, TrustedProxies: []netip.Prefix{netip.MustParsePrefix("192.0.2.0/24")}})

	if recorder := postRegister(router, validRegisterBody, nil); recorder.Code != http.StatusForbidden || fake.calls != 0 {
		t.Fatalf("plain http must be refused before reaching the service, got %d", recorder.Code)
	}
	if recorder := postRegister(router, validRegisterBody, map[string]string{"X-Forwarded-Proto": "https"}); recorder.Code != http.StatusCreated {
		t.Fatalf("https via proxy must be accepted, got %d", recorder.Code)
	}

	fake.calls = 0
	for name, trusted := range map[string][]netip.Prefix{"no proxies": nil, "another proxy": {netip.MustParsePrefix("10.0.0.0/8")}} {
		router := newRegisterRouter(fake, ProvisioningOptions{RequireHTTPS: true, TrustedProxies: trusted})
		if recorder := postRegister(router, validRegisterBody, map[string]string{"X-Forwarded-Proto": "https"}); recorder.Code != http.StatusForbidden || fake.calls != 0 {
			t.Fatalf("%s: a forwarded header from an untrusted peer must be ignored, got %d", name, recorder.Code)
		}
	}
}

func TestRegisterEndpointRateLimit(t *testing.T) {
	router := newRegisterRouter(&fakeProvisioningService{registerErr: repositories.ErrProvisioningTokenInvalid}, ProvisioningOptions{RegisterRateLimit: 2})
	codes := []int{}
	for i := 0; i < 3; i++ {
		codes = append(codes, postRegister(router, validRegisterBody, nil).Code)
	}
	if codes[0] != 401 || codes[1] != 401 || codes[2] != http.StatusTooManyRequests {
		t.Fatalf("unexpected codes %v", codes)
	}
}

type fakeAuthorizer struct {
	authErr    error
	publishErr error
	subErr     error
	lastTopics []string
}

func (fake *fakeAuthorizer) Authenticate(context.Context, string, string, string) error {
	return fake.authErr
}

func (fake *fakeAuthorizer) AuthorizePublish(context.Context, string, string) error {
	return fake.publishErr
}

func (fake *fakeAuthorizer) AuthorizeSubscribe(_ context.Context, _ string, topics []string) error {
	fake.lastTopics = topics
	return fake.subErr
}

func callWebhook(fake *fakeAuthorizer, hook string, headerHook string, body string) string {
	gin.SetMode(gin.TestMode)
	router := gin.New()
	RegisterVerneMQWebhookRoutes(router, slog.New(slog.NewTextHandler(io.Discard, nil)), fake)

	request := httptest.NewRequest(http.MethodPost, "/vernemq/"+hook, bytes.NewBufferString(body))
	request.Header.Set("vernemq-hook", headerHook)
	recorder := httptest.NewRecorder()
	router.ServeHTTP(recorder, request)
	return strings.TrimSpace(recorder.Body.String())
}

func TestWebhookContract(t *testing.T) {
	const ok = `{"result":"ok"}`
	const denied = `{"result":{"error":"not_authorized"}}`
	register := `{"peer_addr":"1.2.3.4","peer_port":1,"username":"u","password":"p","mountpoint":"","client_id":"u","clean_session":true}`
	publish := `{"username":"u","client_id":"u","mountpoint":"","qos":1,"topic":"agronode/u/telemetry","payload":"e30=","retain":false}`
	subscribe := `{"username":"u","client_id":"u","mountpoint":"","topics":[{"topic":"agronode/u/activation","qos":1},{"topic":"x","qos":0}]}`

	allow := &fakeAuthorizer{}
	if got := callWebhook(allow, "auth_on_register", "auth_on_register", register); got != ok {
		t.Errorf("register allow: %s", got)
	}
	if got := callWebhook(allow, "auth_on_publish", "auth_on_publish", publish); got != ok {
		t.Errorf("publish allow: %s", got)
	}
	if got := callWebhook(allow, "auth_on_subscribe", "auth_on_subscribe", subscribe); got != ok || len(allow.lastTopics) != 2 {
		t.Errorf("subscribe allow: %s %v", got, allow.lastTopics)
	}

	deny := &fakeAuthorizer{authErr: services.ErrMQTTNotAuthorized, publishErr: services.ErrMQTTNotAuthorized, subErr: services.ErrMQTTNotAuthorized}
	if got := callWebhook(deny, "auth_on_register", "auth_on_register", register); got != denied {
		t.Errorf("register deny: %s", got)
	}
	if got := callWebhook(deny, "auth_on_publish", "auth_on_publish", publish); got != denied {
		t.Errorf("publish deny: %s", got)
	}
	if got := callWebhook(deny, "auth_on_subscribe", "auth_on_subscribe", subscribe); got != denied {
		t.Errorf("subscribe deny: %s", got)
	}

	broken := &fakeAuthorizer{authErr: errors.New("db down")}
	if got := callWebhook(broken, "auth_on_register", "auth_on_register", register); got != `{"result":{"error":"internal_error"}}` {
		t.Errorf("backend errors must fail closed: %s", got)
	}
	if got := callWebhook(allow, "auth_on_register", "auth_on_register", `{"username":"u","mountpoint":"other"}`); got != denied {
		t.Errorf("non-default mountpoint must be denied: %s", got)
	}
	if got := callWebhook(allow, "auth_on_register", "auth_on_publish", register); got == ok {
		t.Errorf("mismatched hook header must not be allowed")
	}
	if got := callWebhook(allow, "auth_on_register", "auth_on_register", `not json`); got != denied {
		t.Errorf("malformed payload must be denied: %s", got)
	}
}
