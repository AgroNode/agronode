package repositories

import (
	"context"
	"errors"
	"testing"
	"time"

	"agronode/backend/internal/models"
)

func storedHardwareID(t *testing.T, repository *GormDeviceRepository, deviceID string) *string {
	t.Helper()

	device, err := repository.GetByDeviceID(context.Background(), deviceID)
	if err != nil {
		t.Fatalf("get %s: %v", deviceID, err)
	}

	return device.HardwareID
}

func TestGormDeviceRepository_CreateNeverOverwritesHardwareID(t *testing.T) {
	repository := NewGormDeviceRepository(newTestSensorDB(t))
	ctx := context.Background()
	first, second := "AABBCCDDEEFF", "112233445566"

	if err := repository.Create(ctx, &models.Device{DeviceID: "node-1", HardwareID: &first}); err != nil {
		t.Fatalf("create: %v", err)
	}

	err := repository.Create(ctx, &models.Device{DeviceID: "node-1", HardwareID: &second})
	if !errors.Is(err, ErrHardwareIDMismatch) {
		t.Fatalf("expected ErrHardwareIDMismatch, got %v", err)
	}
	if stored := storedHardwareID(t, repository, "node-1"); stored == nil || *stored != first {
		t.Fatalf("stored hardware id must stay %s, got %v", first, stored)
	}

	same := "AABBCCDDEEFF"
	if err := repository.Create(ctx, &models.Device{DeviceID: "node-1", HardwareID: &same}); err != nil {
		t.Fatalf("re-registering with the same hardware id must succeed: %v", err)
	}
}

func TestGormDeviceRepository_CreateFillsMissingHardwareID(t *testing.T) {
	repository := NewGormDeviceRepository(newTestSensorDB(t))
	ctx := context.Background()

	if err := repository.Create(ctx, &models.Device{DeviceID: "node-1"}); err != nil {
		t.Fatalf("create without hardware id: %v", err)
	}

	hardwareID := "AABBCCDDEEFF"
	if err := repository.Create(ctx, &models.Device{DeviceID: "node-1", HardwareID: &hardwareID}); err != nil {
		t.Fatalf("create with hardware id: %v", err)
	}
	if stored := storedHardwareID(t, repository, "node-1"); stored == nil || *stored != hardwareID {
		t.Fatalf("expected hardware id to be filled in, got %v", stored)
	}

	if err := repository.Create(ctx, &models.Device{DeviceID: "node-1"}); err != nil {
		t.Fatalf("re-registering without hardware id must succeed: %v", err)
	}
	if stored := storedHardwareID(t, repository, "node-1"); stored == nil || *stored != hardwareID {
		t.Fatalf("hardware id must survive a registration without one, got %v", stored)
	}
}

func TestGormDeviceRepository_CreateRespectsOwnership(t *testing.T) {
	repository := NewGormDeviceRepository(newTestSensorDB(t))
	ctx := context.Background()
	one, two := uint(1), uint(2)
	hardwareID, otherHardwareID := "AABBCCDDEEFF", "112233445566"

	if err := repository.Create(ctx, &models.Device{DeviceID: "owned", OrganizationID: &one}); err != nil {
		t.Fatal(err)
	}
	err := repository.Create(ctx, &models.Device{DeviceID: "owned", OrganizationID: &two, HardwareID: &hardwareID})
	if !errors.Is(err, ErrDeviceNotFound) {
		t.Fatalf("a device of another organization must look missing, got %v", err)
	}
	stored, err := repository.GetByDeviceID(ctx, "owned")
	if err != nil || *stored.OrganizationID != one || stored.HardwareID != nil {
		t.Fatalf("a rejected registration must change nothing, got %+v (%v)", stored, err)
	}

	if err := repository.Create(ctx, &models.Device{DeviceID: "unowned", HardwareID: &hardwareID}); err != nil {
		t.Fatal(err)
	}
	if err := repository.Create(ctx, &models.Device{DeviceID: "unowned", OrganizationID: &two, HardwareID: &otherHardwareID}); !errors.Is(err, ErrHardwareIDMismatch) {
		t.Fatalf("expected ErrHardwareIDMismatch, got %v", err)
	}
	if stored, err = repository.GetByDeviceID(ctx, "unowned"); err != nil || stored.OrganizationID != nil {
		t.Fatalf("a hardware mismatch must not claim the device, got %+v (%v)", stored, err)
	}

	claimed := &models.Device{DeviceID: "unowned", OrganizationID: &two}
	if err := repository.Create(ctx, claimed); err != nil {
		t.Fatal(err)
	}
	if *claimed.OrganizationID != two || claimed.HardwareID == nil || *claimed.HardwareID != hardwareID {
		t.Fatalf("expected the stored row to be returned, got %+v", claimed)
	}
}

func TestGormDeviceRepository_BindRegistrationDuplicateHardwareIDDoesNotClaim(t *testing.T) {
	db := newTestSensorDB(t)
	if err := db.Exec("CREATE UNIQUE INDEX idx_devices_hardware_id ON devices (hardware_id) WHERE hardware_id IS NOT NULL").Error; err != nil {
		t.Fatalf("create hardware_id index: %v", err)
	}
	repository := NewGormDeviceRepository(db)
	ctx := context.Background()
	taken := "AABBCCDDEEFF"

	if err := repository.Create(ctx, &models.Device{DeviceID: "node-1", HardwareID: &taken}); err != nil {
		t.Fatalf("create node-1: %v", err)
	}
	if err := repository.Create(ctx, &models.Device{DeviceID: "node-2"}); err != nil {
		t.Fatalf("create node-2: %v", err)
	}

	other := "AABBCCDDEEFF"
	organizationID := uint(1)
	err := repository.BindRegistration(ctx, "node-2", &organizationID, &other)
	if !errors.Is(err, ErrDuplicateHardwareID) {
		t.Fatalf("expected ErrDuplicateHardwareID, got %v", err)
	}
	stored, err := repository.GetByDeviceID(ctx, "node-2")
	if err != nil || stored.OrganizationID != nil || stored.HardwareID != nil {
		t.Fatalf("a rejected registration must change nothing, got %+v (%v)", stored, err)
	}
}

func TestGormDeviceRepository_BindRegistrationNeverReplacesValues(t *testing.T) {
	repository := NewGormDeviceRepository(newTestSensorDB(t))
	ctx := context.Background()
	first, second := "AABBCCDDEEFF", "112233445566"
	one, two := uint(1), uint(2)

	if err := repository.Create(ctx, &models.Device{DeviceID: "node-1"}); err != nil {
		t.Fatalf("create: %v", err)
	}
	if err := repository.BindRegistration(ctx, "node-1", &one, &first); err != nil {
		t.Fatalf("first bind: %v", err)
	}
	if err := repository.BindRegistration(ctx, "node-1", &one, &first); err != nil {
		t.Fatalf("repeating the same bind must succeed: %v", err)
	}
	if err := repository.BindRegistration(ctx, "node-1", nil, &second); !errors.Is(err, ErrHardwareIDMismatch) {
		t.Fatalf("expected ErrHardwareIDMismatch, got %v", err)
	}
	if err := repository.BindRegistration(ctx, "node-1", &two, &second); !errors.Is(err, ErrDeviceNotFound) {
		t.Fatalf("a device of another organization must look missing, got %v", err)
	}
	if err := repository.BindRegistration(ctx, "missing", &one, nil); !errors.Is(err, ErrDeviceNotFound) {
		t.Fatalf("expected ErrDeviceNotFound, got %v", err)
	}

	stored, err := repository.GetByDeviceID(ctx, "node-1")
	if err != nil || *stored.HardwareID != first || *stored.OrganizationID != one {
		t.Fatalf("stored values must not change, got %+v (%v)", stored, err)
	}
}

func TestGormDeviceRepository_StaleUpdateKeepsSecurityFields(t *testing.T) {
	db := newTestSensorDB(t)
	repository, provisioning := NewGormDeviceRepository(db), NewGormProvisioningRepository(db)
	ctx := context.Background()
	username := "node-1"

	if err := db.Create(&models.Device{DeviceID: "node-1", MQTTUsername: &username, MQTTPasswordHash: "old", LifecycleStatus: models.LifecycleActive}).Error; err != nil {
		t.Fatal(err)
	}
	stale, err := repository.GetByDeviceID(ctx, "node-1")
	if err != nil {
		t.Fatal(err)
	}

	if err := provisioning.SetCredentials(ctx, "node-1", "new", time.Now()); err != nil {
		t.Fatal(err)
	}
	if err := provisioning.SetLifecycleStatus(ctx, "node-1", models.LifecycleRevoked); err != nil {
		t.Fatal(err)
	}
	organizationID, hardwareID := uint(1), "AABBCCDDEEFF"
	if err := repository.BindRegistration(ctx, "node-1", &organizationID, &hardwareID); err != nil {
		t.Fatal(err)
	}

	staleOrganizationID, staleHardwareID := uint(2), "112233445566"
	stale.OrganizationID, stale.HardwareID = &staleOrganizationID, &staleHardwareID
	stale.Status = models.DeviceStatusOnline
	if err := repository.Update(ctx, stale); err != nil {
		t.Fatal(err)
	}

	stored, err := repository.GetByDeviceID(ctx, "node-1")
	if err != nil {
		t.Fatal(err)
	}
	if stored.Status != models.DeviceStatusOnline {
		t.Fatalf("the update itself must be saved, got status %q", stored.Status)
	}
	if stored.LifecycleStatus != models.LifecycleRevoked || stored.MQTTPasswordHash != "new" || stored.CredentialsRotatedAt == nil {
		t.Fatalf("a stale update undid revocation or rotation: %+v", stored)
	}
	if *stored.OrganizationID != organizationID || *stored.HardwareID != hardwareID {
		t.Fatalf("a stale update changed ownership or hardware id: %+v", stored)
	}
}

func TestGormDeviceRepository_DuplicateHardwareID(t *testing.T) {
	db := newTestSensorDB(t)
	if err := db.Exec("CREATE UNIQUE INDEX idx_devices_hardware_id ON devices (hardware_id) WHERE hardware_id IS NOT NULL").Error; err != nil {
		t.Fatalf("create hardware_id index: %v", err)
	}
	repository := NewGormDeviceRepository(db)
	ctx := context.Background()
	hardwareID := "AABBCCDDEEFF"

	if err := repository.Create(ctx, &models.Device{DeviceID: "node-1", HardwareID: &hardwareID}); err != nil {
		t.Fatalf("create first device: %v", err)
	}

	duplicate := "AABBCCDDEEFF"
	err := repository.Create(ctx, &models.Device{DeviceID: "node-2", HardwareID: &duplicate})
	if !errors.Is(err, ErrDuplicateHardwareID) {
		t.Fatalf("expected ErrDuplicateHardwareID, got %v", err)
	}
}
