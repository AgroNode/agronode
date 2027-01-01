package services

import (
	"context"
	"errors"
	"log/slog"
	"net/mail"
	"strings"
	"time"
	"unicode/utf8"

	"agronode/backend/internal/auth"
	"agronode/backend/internal/models"
	"agronode/backend/internal/repositories"
	"agronode/backend/internal/tenancy"
)

const (
	maxNameLength     = 100
	minPasswordLength = 8
	maxPasswordBytes  = 72 // bcrypt limit
)

var (
	ErrAdminValidation = errors.New("invalid input")
	ErrSessionRevoked  = errors.New("session is no longer valid")
)

// AdminService manages organizations, their locations and accounts, and the ownership of devices.
type AdminService struct {
	repository *repositories.GormAdminRepository
	logger     *slog.Logger
}

func NewAdminService(repository *repositories.GormAdminRepository, logger *slog.Logger) *AdminService {
	return &AdminService{repository: repository, logger: logger}
}

func (service *AdminService) audit(ctx context.Context, event string, fields ...any) {
	account, _ := tenancy.AccountFromContext(ctx)
	service.logger.Info("audit", append([]any{"event", event, "by", account.Email}, fields...)...)
}

func normalizeName(name string) (string, error) {
	name = strings.TrimSpace(name)
	if name == "" || utf8.RuneCountInString(name) > maxNameLength {
		return "", errors.Join(ErrAdminValidation, errors.New("name must have 1 to 100 characters"))
	}
	return name, nil
}

func hashAccountPassword(password string) (string, error) {
	if utf8.RuneCountInString(password) < minPasswordLength || len(password) > maxPasswordBytes {
		return "", errors.Join(ErrAdminValidation, errors.New("password must have at least 8 characters and at most 72 bytes"))
	}
	return auth.HashPassword(password)
}

func (service *AdminService) ListOrganizations(ctx context.Context) ([]repositories.OrganizationOverview, error) {
	return service.repository.ListOrganizations(ctx)
}

func (service *AdminService) CreateOrganization(ctx context.Context, name string) (*models.Organization, error) {
	name, err := normalizeName(name)
	if err != nil {
		return nil, err
	}
	organization, err := service.repository.CreateOrganization(ctx, name)
	if err != nil {
		return nil, err
	}
	service.audit(ctx, "organization.created", "organizationId", organization.ID)
	return organization, nil
}

func (service *AdminService) RenameOrganization(ctx context.Context, id uint, name string) error {
	name, err := normalizeName(name)
	if err != nil {
		return err
	}
	if err := service.repository.RenameOrganization(ctx, id, name); err != nil {
		return err
	}
	service.audit(ctx, "organization.renamed", "organizationId", id)
	return nil
}

func (service *AdminService) DeleteOrganization(ctx context.Context, id uint) error {
	if err := service.repository.DeleteOrganization(ctx, id); err != nil {
		return err
	}
	service.audit(ctx, "organization.deleted", "organizationId", id)
	return nil
}

func (service *AdminService) ListUsers(ctx context.Context, organizationID uint) ([]models.User, error) {
	return service.repository.ListUsers(ctx, organizationID)
}

// CreateUser adds an account that sees only its own organization.
func (service *AdminService) CreateUser(ctx context.Context, organizationID uint, email, password string) (*models.User, error) {
	email = strings.ToLower(strings.TrimSpace(email))
	if address, err := mail.ParseAddress(email); err != nil || address.Address != email {
		return nil, errors.Join(ErrAdminValidation, errors.New("email is not valid"))
	}
	passwordHash, err := hashAccountPassword(password)
	if err != nil {
		return nil, err
	}

	user := &models.User{OrganizationID: organizationID, Email: email, PasswordHash: passwordHash, Role: models.UserRoleOrganization}
	if err := service.repository.CreateUser(ctx, user); err != nil {
		return nil, err
	}
	service.audit(ctx, "account.created", "userId", user.ID, "organizationId", organizationID)
	return user, nil
}

// SetPassword also ends every session of the account.
func (service *AdminService) SetPassword(ctx context.Context, userID uint, password string) error {
	passwordHash, err := hashAccountPassword(password)
	if err != nil {
		return err
	}
	if err := service.repository.SetPassword(ctx, userID, passwordHash, time.Now().UTC()); err != nil {
		return err
	}
	service.audit(ctx, "account.password_reset", "userId", userID)
	return nil
}

// DeleteUser also ends every session of the account.
func (service *AdminService) DeleteUser(ctx context.Context, userID uint) error {
	if err := service.repository.DeleteUser(ctx, userID); err != nil {
		return err
	}
	service.audit(ctx, "account.deleted", "userId", userID)
	return nil
}

func (service *AdminService) MoveDevice(ctx context.Context, deviceID string, organizationID uint) error {
	if err := validateDeviceID(deviceID); err != nil {
		return err
	}
	if err := service.repository.MoveDevice(ctx, deviceID, organizationID); err != nil {
		return err
	}
	service.audit(ctx, "device.moved", "deviceId", deviceID, "organizationId", organizationID)
	return nil
}

// ValidateSubscriberAccess compares the session in the context with the current account. Session tokens are
// stateless, so without this check a deleted account would keep working until its token expires.
func (service *AdminService) ValidateSubscriberAccess(ctx context.Context) error {
	account, ok := tenancy.AccountFromContext(ctx)
	if !ok {
		return ErrSessionRevoked
	}
	user, err := service.repository.FindAccount(ctx, account.Email, account.OrganizationID)
	if errors.Is(err, repositories.ErrUserNotFound) {
		return ErrSessionRevoked
	}
	if err != nil {
		return err
	}
	if models.NormalizeUserRole(user.Role) != account.Role {
		return ErrSessionRevoked
	}
	if account.PasswordVersion != auth.PasswordVersion(user.PasswordHash) {
		return ErrSessionRevoked
	}
	return nil
}
