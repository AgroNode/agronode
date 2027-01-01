package server

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"agronode/backend/internal/auth"
	"agronode/backend/internal/database"
	"agronode/backend/internal/handlers"
	"agronode/backend/internal/models"
	"agronode/backend/internal/realtime"
	"agronode/backend/internal/repositories"
	"agronode/backend/internal/services"
	"github.com/gin-gonic/gin"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
)

type adminFixture struct {
	db     *gorm.DB
	router *gin.Engine
	admin  string
}

// newTemporaryPostgres creates a database that is dropped when the test ends.
func newTemporaryPostgres(t *testing.T, dsn string) *gorm.DB {
	t.Helper()
	parsed, err := url.Parse(dsn)
	if err != nil {
		t.Fatal(err)
	}
	if host := parsed.Hostname(); host != "localhost" && host != "127.0.0.1" {
		t.Fatalf("refusing to use non-local host %q", host)
	}
	server, err := gorm.Open(postgres.Open(dsn), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	name := fmt.Sprintf("agronode_admintest_%d", time.Now().UnixNano())
	if err := server.Exec("CREATE DATABASE " + name).Error; err != nil {
		t.Fatal(err)
	}
	parsed.Path = "/" + name
	db, err := gorm.Open(postgres.Open(parsed.String()), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if connection, err := db.DB(); err == nil {
			connection.Close()
		}
		if err := server.Exec("DROP DATABASE " + name).Error; err != nil {
			t.Error(err)
		}
		if connection, err := server.DB(); err == nil {
			connection.Close()
		}
	})
	return db
}

// newAdminFixture has organization 1 with the administrator and the devices "own" and "own-pump", and
// organization 2 with the device "foreign". It uses PostgreSQL when AGRONODE_TEST_POSTGRES_DSN is set, else SQLite.
func newAdminFixture(t *testing.T) *adminFixture {
	t.Helper()
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	var db *gorm.DB

	if dsn := os.Getenv("AGRONODE_TEST_POSTGRES_DSN"); dsn != "" {
		db = newTemporaryPostgres(t, dsn)
		if err := database.RunMigrations(context.Background(), db, logger); err != nil {
			t.Fatal(err)
		}
	} else {
		db = newIsolationFixture(t).db
		for _, statement := range []string{
			`DELETE FROM devices`,
			`CREATE TABLE organizations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, slug TEXT UNIQUE, created_at DATETIME, updated_at DATETIME)`,
			`CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, organization_id INTEGER NOT NULL, email TEXT NOT NULL, full_name TEXT,
				password_hash TEXT, role TEXT, last_login_at DATETIME, password_changed_at DATETIME, created_at DATETIME, updated_at DATETIME)`,
			`CREATE TABLE asset_groups (id INTEGER PRIMARY KEY AUTOINCREMENT, organization_id INTEGER NOT NULL, name TEXT NOT NULL, created_at DATETIME, updated_at DATETIME)`,
			`CREATE TABLE asset_sections (id INTEGER PRIMARY KEY AUTOINCREMENT, organization_id INTEGER NOT NULL, asset_group_id INTEGER, name TEXT NOT NULL, created_at DATETIME, updated_at DATETIME)`,
			`CREATE TABLE asset_units (id INTEGER PRIMARY KEY AUTOINCREMENT, organization_id INTEGER NOT NULL, asset_section_id INTEGER NOT NULL, name TEXT NOT NULL, boundary TEXT, created_at DATETIME, updated_at DATETIME)`,
		} {
			if err := db.Exec(statement).Error; err != nil {
				t.Fatal(err)
			}
		}
	}

	hash, err := auth.HashPassword("admin-password")
	if err != nil {
		t.Fatal(err)
	}
	one, two := uint(1), uint(2)
	newDevice := func(id string, organizationID *uint) *models.Device {
		return &models.Device{DeviceID: id, OrganizationID: organizationID, LifecycleStatus: models.LifecyclePending, Tags: []string{},
			DesiredState: models.DeviceShadowState{}, ReportedState: models.DeviceShadowState{}, DiscoveredSensors: []string{}}
	}
	for _, row := range []any{
		// Fixed IDs, like the bootstrap organization.
		&models.Organization{ID: 1, Name: "AgroNode", Slug: "default"},
		&models.Organization{ID: 2, Name: "Second", Slug: "second"},
		&models.User{OrganizationID: 1, Email: "admin@example.test", PasswordHash: hash, Role: models.UserRoleAdmin},
		newDevice("own", &one),
		newDevice("own-pump", &one),
		newDevice("foreign", &two),
	} {
		if err := db.Create(row).Error; err != nil {
			t.Fatal(err)
		}
	}

	devices := repositories.NewGormDeviceRepository(db)
	session := auth.SessionConfig{Secret: realtimeTestSecret, TTL: time.Hour}
	fixture := &adminFixture{db: db, router: NewRouter(logger, realtimeTestSecret,
		services.NewAuthLoginService(repositories.NewGormUserRepository(db), session), nil, nil, nil,
		services.NewDeviceService(devices, logger), services.NewOrganizationService(repositories.NewGormOrganizationRepository(db)),
		realtime.NewHub(logger), nil, nil, handlers.ProvisioningOptions{},
		services.NewAdminService(repositories.NewGormAdminRepository(db), logger))}
	fixture.admin = fixture.login(t, "admin@example.test", "admin-password")
	return fixture
}

func (fixture *adminFixture) send(token, method, path, body string) *httptest.ResponseRecorder {
	request := httptest.NewRequest(method, path, strings.NewReader(body))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Authorization", "Bearer "+token)
	recorder := httptest.NewRecorder()
	fixture.router.ServeHTTP(recorder, request)
	return recorder
}

func (fixture *adminFixture) expect(t *testing.T, token, method, path, body string, status int) string {
	t.Helper()
	response := fixture.send(token, method, path, body)
	if response.Code != status {
		t.Fatalf("%s %s: status %d, want %d: %s", method, path, response.Code, status, response.Body)
	}
	return response.Body.String()
}

func (fixture *adminFixture) create(t *testing.T, path, body string) uint {
	t.Helper()
	var created struct {
		ID uint `json:"id"`
	}
	if err := json.Unmarshal([]byte(fixture.expect(t, fixture.admin, http.MethodPost, path, body, http.StatusCreated)), &created); err != nil {
		t.Fatal(err)
	}
	return created.ID
}

func (fixture *adminFixture) login(t *testing.T, email, password string) string {
	t.Helper()
	body := fixture.expect(t, "", http.MethodPost, "/api/auth/login", fmt.Sprintf(`{"email":%q,"password":%q}`, email, password), http.StatusOK)
	var session struct {
		Token string `json:"token"`
	}
	if err := json.Unmarshal([]byte(body), &session); err != nil || session.Token == "" {
		t.Fatalf("no token in %s (%v)", body, err)
	}
	return session.Token
}

func TestAdminRoutesRequireAdminRole(t *testing.T) {
	fixture := newAdminFixture(t)
	fixture.create(t, "/api/admin/organizations/1/users", `{"email":"farmer@example.test","password":"password1"}`)
	farmer := fixture.login(t, "farmer@example.test", "password1")

	for _, route := range [][3]string{
		{http.MethodGet, "/api/admin/organizations", ""},
		{http.MethodPost, "/api/admin/organizations", `{"name":"X"}`},
		{http.MethodPatch, "/api/admin/organizations/1", `{"name":"X"}`},
		{http.MethodDelete, "/api/admin/organizations/2", ""},
		{http.MethodGet, "/api/admin/organizations/1/users", ""},
		{http.MethodPost, "/api/admin/organizations/1/users", `{"email":"x@example.test","password":"password1"}`},
		{http.MethodPut, "/api/admin/users/1/password", `{"password":"password1"}`},
		{http.MethodDelete, "/api/admin/users/1", ""},
		{http.MethodPut, "/api/admin/devices/foreign/organization", `{"organizationId":1}`},
		{http.MethodPost, "/api/admin/organizations/1/farms", `{"name":"X"}`},
		{http.MethodPost, "/api/admin/farms/1/fields", `{"name":"X"}`},
		{http.MethodPost, "/api/admin/fields/1/zones", `{"name":"X"}`},
		{http.MethodPatch, "/api/admin/farms/1", `{"name":"X"}`},
		{http.MethodPatch, "/api/admin/fields/1", `{"name":"X"}`},
		{http.MethodPatch, "/api/admin/zones/1", `{"name":"X"}`},
		{http.MethodDelete, "/api/admin/farms/1", ""},
		{http.MethodDelete, "/api/admin/fields/1", ""},
		{http.MethodDelete, "/api/admin/zones/1", ""},
		{http.MethodPut, "/api/admin/zones/1/boundary", `{"boundary":null}`},
		{http.MethodPut, "/api/admin/devices/own/zone", `{"zoneId":null}`},
	} {
		fixture.expect(t, farmer, route[0], route[1], route[2], http.StatusForbidden)
		fixture.expect(t, "", route[0], route[1], route[2], http.StatusUnauthorized)
	}
}

func TestAdminManagesOrganizations(t *testing.T) {
	fixture := newAdminFixture(t)

	id := fixture.create(t, "/api/admin/organizations", `{"name":" Farma Hadžić "}`)
	if id != 3 {
		t.Fatalf("organization id %d, want 3", id)
	}
	fixture.create(t, "/api/admin/organizations", `{"name":"Another"}`)
	path := fmt.Sprintf("/api/admin/organizations/%d", id)
	fixture.expect(t, fixture.admin, http.MethodPost, "/api/admin/organizations", `{"name":"another"}`, http.StatusConflict)
	fixture.expect(t, fixture.admin, http.MethodPost, "/api/admin/organizations", `{"name":"  "}`, http.StatusBadRequest)
	fixture.expect(t, fixture.admin, http.MethodPatch, path, `{"name":"Another"}`, http.StatusConflict)
	fixture.expect(t, fixture.admin, http.MethodPatch, path, `{"name":"farma hadžić"}`, http.StatusNoContent)
	fixture.expect(t, fixture.admin, http.MethodPatch, "/api/admin/organizations/99", `{"name":"Nobody"}`, http.StatusNotFound)

	list := fixture.expect(t, fixture.admin, http.MethodGet, "/api/admin/organizations", "", http.StatusOK)
	if !strings.Contains(list, `{"id":1,"name":"AgroNode","deviceCount":2,"userCount":1}`) || !strings.Contains(list, `"name":"farma hadžić"`) {
		t.Fatalf("unexpected list %s", list)
	}

	user := fixture.create(t, path+"/users", `{"email":"farmer@example.test","password":"password1"}`)
	fixture.expect(t, fixture.admin, http.MethodDelete, path, "", http.StatusConflict)
	fixture.expect(t, fixture.admin, http.MethodDelete, fmt.Sprintf("/api/admin/users/%d", user), "", http.StatusNoContent)
	fixture.expect(t, fixture.admin, http.MethodDelete, path, "", http.StatusNoContent)
	fixture.expect(t, fixture.admin, http.MethodDelete, path, "", http.StatusNotFound)
	fixture.expect(t, fixture.admin, http.MethodDelete, "/api/admin/organizations/2", "", http.StatusConflict)
}

func TestAdminManagesAccounts(t *testing.T) {
	fixture := newAdminFixture(t)
	const users = "/api/admin/organizations/2/users"

	id := fixture.create(t, users, `{"email":"Farmer@Example.test","password":"password1"}`)
	fixture.expect(t, fixture.admin, http.MethodPost, "/api/admin/organizations/1/users", `{"email":"farmer@example.test","password":"password1"}`, http.StatusConflict)
	fixture.expect(t, fixture.admin, http.MethodPost, users, `{"email":"other@example.test","password":"short"}`, http.StatusBadRequest)
	fixture.expect(t, fixture.admin, http.MethodPost, users, `{"email":"not an email","password":"password1"}`, http.StatusBadRequest)
	fixture.expect(t, fixture.admin, http.MethodPost, "/api/admin/organizations/99/users", `{"email":"other@example.test","password":"password1"}`, http.StatusNotFound)
	if list := fixture.expect(t, fixture.admin, http.MethodGet, users, "", http.StatusOK); strings.Contains(strings.ToLower(list), "hash") {
		t.Fatalf("password data in %s", list)
	}

	farmer := fixture.login(t, "farmer@example.test", "password1")
	devices := fixture.expect(t, farmer, http.MethodGet, "/api/devices", "", http.StatusOK)
	if !strings.Contains(devices, `"foreign"`) || strings.Contains(devices, `"own"`) {
		t.Fatalf("wrong devices %s", devices)
	}

	// The reset follows the login immediately, so a check based on whole seconds would keep the old session.
	fixture.expect(t, fixture.admin, http.MethodPut, fmt.Sprintf("/api/admin/users/%d/password", id), `{"password":"password2"}`, http.StatusNoContent)
	fixture.expect(t, farmer, http.MethodGet, "/api/devices", "", http.StatusUnauthorized)
	fixture.expect(t, "", http.MethodPost, "/api/auth/login", `{"email":"farmer@example.test","password":"password1"}`, http.StatusUnauthorized)

	farmer = fixture.login(t, "farmer@example.test", "password2")
	fixture.expect(t, farmer, http.MethodGet, "/api/devices", "", http.StatusOK)

	// Setting the same password again also ends the session.
	fixture.expect(t, fixture.admin, http.MethodPut, fmt.Sprintf("/api/admin/users/%d/password", id), `{"password":"password2"}`, http.StatusNoContent)
	fixture.expect(t, farmer, http.MethodGet, "/api/devices", "", http.StatusUnauthorized)
	farmer = fixture.login(t, "farmer@example.test", "password2")
	fixture.expect(t, farmer, http.MethodGet, "/api/devices", "", http.StatusOK)
	fixture.expect(t, fixture.admin, http.MethodDelete, fmt.Sprintf("/api/admin/users/%d", id), "", http.StatusNoContent)
	fixture.expect(t, farmer, http.MethodGet, "/api/devices", "", http.StatusUnauthorized)

	// Administrators cannot be changed here, so nobody can lock themselves out.
	fixture.expect(t, fixture.admin, http.MethodDelete, "/api/admin/users/1", "", http.StatusNotFound)
	fixture.expect(t, fixture.admin, http.MethodPut, "/api/admin/users/1/password", `{"password":"password2"}`, http.StatusNotFound)
}

func TestAdminMovesDevices(t *testing.T) {
	fixture := newAdminFixture(t)
	owner := func(id string) uint {
		var device models.Device
		if err := fixture.db.Where("device_id = ?", id).First(&device).Error; err != nil {
			t.Fatal(err)
		}
		if device.ZoneID != nil {
			t.Fatalf("%s kept its zone", id)
		}
		return *device.OrganizationID
	}
	const body = `{"organizationId":2}`

	pump := "own-pump"
	if err := fixture.db.Create(&models.Sensor{DeviceID: "own", SensorID: "temperature"}).Error; err != nil {
		t.Fatal(err)
	}
	if err := fixture.db.Create(&models.SensorTriggerEntity{DeviceID: "own", SensorID: "temperature", TargetDeviceID: &pump}).Error; err != nil {
		t.Fatal(err)
	}
	fixture.expect(t, fixture.admin, http.MethodPut, "/api/admin/devices/own/organization", body, http.StatusConflict)
	fixture.expect(t, fixture.admin, http.MethodPut, "/api/admin/devices/own-pump/organization", body, http.StatusConflict)
	if owner("own") != 1 || owner("own-pump") != 1 {
		t.Fatal("a refused move changed the owner")
	}

	// A rule on the device itself moves with it.
	self := "own"
	if err := fixture.db.Model(&models.SensorTriggerEntity{}).Where("device_id = ?", "own").Update("target_device_id", self).Error; err != nil {
		t.Fatal(err)
	}
	fixture.expect(t, fixture.admin, http.MethodPut, "/api/admin/devices/own/organization", body, http.StatusNoContent)
	fixture.expect(t, fixture.admin, http.MethodPut, "/api/admin/devices/own-pump/organization", body, http.StatusNoContent)
	if owner("own") != 2 || owner("own-pump") != 2 {
		t.Fatal("device was not moved")
	}
	fixture.expect(t, fixture.admin, http.MethodPut, "/api/admin/devices/own/organization", `{"organizationId":99}`, http.StatusNotFound)
	fixture.expect(t, fixture.admin, http.MethodPut, "/api/admin/devices/missing/organization", body, http.StatusNotFound)

	devices := fixture.expect(t, fixture.admin, http.MethodGet, "/api/devices", "", http.StatusOK)
	if !strings.Contains(devices, `"organizationId":2`) || !strings.Contains(devices, `"lifecycleStatus":"pending"`) {
		t.Fatalf("ownership missing in %s", devices)
	}
}

func TestAdminManagesLocations(t *testing.T) {
	fixture := newAdminFixture(t)
	path := func(format string, id uint) string { return fmt.Sprintf("/api/admin/"+format, id) }
	admin := func(method, path, body string, status int) {
		t.Helper()
		fixture.expect(t, fixture.admin, method, path, body, status)
	}
	locations := func(token string) string {
		t.Helper()
		return fixture.expect(t, token, http.MethodGet, "/api/locations", "", http.StatusOK)
	}
	if list := locations(fixture.admin); list != "[]" {
		t.Fatalf("unexpected locations %s", list)
	}

	farm := fixture.create(t, "/api/admin/organizations/1/farms", `{"name":" Živinice "}`)
	otherFarm := fixture.create(t, "/api/admin/organizations/1/farms", `{"name":"Tuzla"}`)
	foreignFarm := fixture.create(t, "/api/admin/organizations/2/farms", `{"name":"Tuzla"}`)
	field := fixture.create(t, path("farms/%d/fields", farm), `{"name":"Greenhouse 1"}`)
	fixture.create(t, path("farms/%d/fields", otherFarm), `{"name":"Greenhouse 1"}`)
	foreignField := fixture.create(t, path("farms/%d/fields", foreignFarm), `{"name":"North"}`)
	zone := fixture.create(t, path("fields/%d/zones", field), `{"name":"A"}`)
	foreignZone := fixture.create(t, path("fields/%d/zones", foreignField), `{"name":"A"}`)

	admin(http.MethodPost, "/api/admin/organizations/1/farms", `{"name":"tuzla"}`, http.StatusConflict)
	admin(http.MethodPost, path("farms/%d/fields", farm), `{"name":"greenhouse 1"}`, http.StatusConflict)
	admin(http.MethodPost, path("fields/%d/zones", field), `{"name":"a"}`, http.StatusConflict)
	admin(http.MethodPost, path("fields/%d/zones", field), `{"name":"  "}`, http.StatusBadRequest)
	admin(http.MethodPost, "/api/admin/organizations/99/farms", `{"name":"X"}`, http.StatusNotFound)
	admin(http.MethodPost, "/api/admin/farms/99/fields", `{"name":"X"}`, http.StatusNotFound)
	admin(http.MethodPost, "/api/admin/fields/99/zones", `{"name":"X"}`, http.StatusNotFound)
	admin(http.MethodPatch, path("farms/%d", farm), `{"name":"Tuzla"}`, http.StatusConflict)
	admin(http.MethodPatch, path("farms/%d", farm), `{"name":"Farm"}`, http.StatusNoContent)
	admin(http.MethodPatch, path("zones/%d", zone), `{"name":"a"}`, http.StatusNoContent)
	admin(http.MethodPatch, "/api/admin/zones/99", `{"name":"X"}`, http.StatusNotFound)

	// An organization account sees only its own locations, whatever it asks for.
	fixture.create(t, "/api/admin/organizations/2/users", `{"email":"farmer@example.test","password":"password1"}`)
	farmer := fixture.login(t, "farmer@example.test", "password1")
	want := fmt.Sprintf(`[{"id":%d,"organizationId":2,"name":"Tuzla","fields":[{"id":%d,"name":"North","zones":[{"id":%d,"name":"A"}]}]}]`, foreignFarm, foreignField, foreignZone)
	for _, query := range []string{"", "?organizationId=1"} {
		if list := fixture.expect(t, farmer, http.MethodGet, "/api/locations"+query, "", http.StatusOK); list != want {
			t.Fatalf("locations %s, want %s", list, want)
		}
	}
	if list := locations(fixture.admin); !strings.Contains(list, `"name":"Farm"`) || !strings.Contains(list, `"organizationId":2`) {
		t.Fatalf("administrator misses locations in %s", list)
	}

	boundary := path("zones/%d/boundary", zone)
	corners := `"boundary":[[44.1,18.1],[44.1,18.2],[44.2,18.2]]`
	for _, invalid := range []string{`[]`, `[[44,18],[44,19]]`, `[[44,18],[44,19],[91,18]]`, `[[44,18],[44,19],[44]]`, `[[44,18],[44,19],[45,18,1]]`, `"x"`} {
		admin(http.MethodPut, boundary, `{"boundary":`+invalid+`}`, http.StatusBadRequest)
	}
	admin(http.MethodPut, "/api/admin/zones/99/boundary", "{"+corners+"}", http.StatusNotFound)
	admin(http.MethodPut, boundary, "{"+corners+"}", http.StatusNoContent)
	admin(http.MethodPatch, path("zones/%d", zone), `{"name":"A"}`, http.StatusNoContent)
	if list := locations(fixture.admin); !strings.Contains(list, `"name":"A",`+corners) {
		t.Fatalf("boundary missing in %s", list)
	}
	admin(http.MethodPut, boundary, `{"boundary":null}`, http.StatusNoContent)
	if list := locations(fixture.admin); strings.Contains(list, "boundary") {
		t.Fatalf("boundary still in %s", list)
	}

	const device = "/api/admin/devices/own/zone"
	inZone := fmt.Sprintf(`{"zoneId":%d}`, zone)
	admin(http.MethodPut, device, fmt.Sprintf(`{"zoneId":%d}`, foreignZone), http.StatusNotFound)
	admin(http.MethodPut, device, `{"zoneId":99}`, http.StatusNotFound)
	admin(http.MethodPut, "/api/admin/devices/missing/zone", inZone, http.StatusNotFound)
	admin(http.MethodPut, "/api/admin/devices/missing/zone", `{"zoneId":null}`, http.StatusNotFound)
	admin(http.MethodPut, device, inZone, http.StatusNoContent)
	if body := fixture.expect(t, fixture.admin, http.MethodGet, "/api/devices/own", "", http.StatusOK); !strings.Contains(body, inZone[1:len(inZone)-1]) {
		t.Fatalf("zone missing in %s", body)
	}

	// Nothing is deleted while something is inside it.
	admin(http.MethodDelete, path("zones/%d", zone), "", http.StatusConflict)
	admin(http.MethodDelete, path("fields/%d", field), "", http.StatusConflict)
	admin(http.MethodDelete, path("farms/%d", farm), "", http.StatusConflict)
	admin(http.MethodPut, device, `{"zoneId":null}`, http.StatusNoContent)
	admin(http.MethodDelete, path("zones/%d", zone), "", http.StatusNoContent)
	admin(http.MethodDelete, path("fields/%d", field), "", http.StatusNoContent)
	admin(http.MethodDelete, path("farms/%d", farm), "", http.StatusNoContent)
	admin(http.MethodDelete, path("farms/%d", farm), "", http.StatusNotFound)

	empty := fixture.create(t, "/api/admin/organizations", `{"name":"Empty"}`)
	last := fixture.create(t, path("organizations/%d/farms", empty), `{"name":"Last"}`)
	admin(http.MethodDelete, path("organizations/%d", empty), "", http.StatusConflict)
	admin(http.MethodDelete, path("farms/%d", last), "", http.StatusNoContent)
	admin(http.MethodDelete, path("organizations/%d", empty), "", http.StatusNoContent)
}

func TestMovedDeviceLeavesItsZone(t *testing.T) {
	fixture := newAdminFixture(t)
	farm := fixture.create(t, "/api/admin/organizations/1/farms", `{"name":"Farm"}`)
	field := fixture.create(t, fmt.Sprintf("/api/admin/farms/%d/fields", farm), `{"name":"Field"}`)
	zone := fixture.create(t, fmt.Sprintf("/api/admin/fields/%d/zones", field), `{"name":"Zone"}`)
	fixture.expect(t, fixture.admin, http.MethodPut, "/api/admin/devices/own/zone", fmt.Sprintf(`{"zoneId":%d}`, zone), http.StatusNoContent)

	// The backend saves presence from a copy that it read before the move.
	devices := repositories.NewGormDeviceRepository(fixture.db)
	stale, err := devices.GetByDeviceID(context.Background(), "own")
	if err != nil || stale.ZoneID == nil {
		t.Fatalf("device is not in the zone (%v)", err)
	}
	fixture.expect(t, fixture.admin, http.MethodPut, "/api/admin/devices/own/organization", `{"organizationId":2}`, http.StatusNoContent)
	if err := devices.Update(context.Background(), stale); err != nil {
		t.Fatal(err)
	}
	moved, err := devices.GetByDeviceID(context.Background(), "own")
	if err != nil || moved.ZoneID != nil || *moved.OrganizationID != 2 {
		t.Fatalf("device after the move: %+v (%v)", moved, err)
	}
}
