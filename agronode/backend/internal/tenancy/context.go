package tenancy

import "context"

type contextKey string

const organizationIDContextKey contextKey = "organization_id"
const userRoleContextKey contextKey = "user_role"
const accountContextKey contextKey = "account"

// Account identifies the session behind a request, so that it can be checked against the current user.
type Account struct {
	Email          string
	OrganizationID uint
	Role           string
	// PasswordVersion is the auth.PasswordVersion the session was opened with.
	PasswordVersion string
}

func WithAccount(ctx context.Context, account Account) context.Context {
	return context.WithValue(ctx, accountContextKey, account)
}

func AccountFromContext(ctx context.Context) (Account, bool) {
	account, ok := ctx.Value(accountContextKey).(Account)
	return account, ok
}

func WithOrganizationID(ctx context.Context, organizationID uint) context.Context {
	if organizationID == 0 {
		return ctx
	}

	return context.WithValue(ctx, organizationIDContextKey, organizationID)
}

func OrganizationIDFromContext(ctx context.Context) (uint, bool) {
	if ctx == nil {
		return 0, false
	}

	value := ctx.Value(organizationIDContextKey)
	if value == nil {
		return 0, false
	}

	organizationID, ok := value.(uint)
	if !ok || organizationID == 0 {
		return 0, false
	}

	return organizationID, true
}

func WithUserRole(ctx context.Context, role string) context.Context {
	if ctx == nil || role == "" {
		return ctx
	}

	return context.WithValue(ctx, userRoleContextKey, role)
}

func UserRoleFromContext(ctx context.Context) (string, bool) {
	if ctx == nil {
		return "", false
	}

	value := ctx.Value(userRoleContextKey)
	if value == nil {
		return "", false
	}

	role, ok := value.(string)
	if !ok || role == "" {
		return "", false
	}

	return role, true
}
