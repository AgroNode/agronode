package services

import (
	"context"
	"fmt"
	"strings"
	"testing"
	"time"

	"agronode/backend/internal/auth"
	"agronode/backend/internal/config"
	"agronode/backend/internal/models"
	"agronode/backend/internal/repositories"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

func bootstrapTestDB(t *testing.T) *gorm.DB {
	t.Helper()
	db, err := gorm.Open(sqlite.Open(fmt.Sprintf("file:%s?mode=memory&cache=shared", t.Name())), &gorm.Config{
		Logger: logger.Default.LogMode(logger.Silent),
	})
	if err != nil {
		t.Fatal(err)
	}
	raw, err := db.DB()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { raw.Close() })
	for _, statement := range []string{
		`CREATE TABLE organizations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, slug TEXT UNIQUE, created_at DATETIME DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME DEFAULT CURRENT_TIMESTAMP)`,
		`CREATE TABLE users (id INTEGER PRIMARY KEY, organization_id INTEGER NOT NULL, email TEXT NOT NULL, full_name TEXT, password_hash TEXT NOT NULL, role TEXT NOT NULL, last_login_at DATETIME, password_changed_at DATETIME, created_at DATETIME DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME DEFAULT CURRENT_TIMESTAMP, UNIQUE(organization_id, email))`,
	} {
		if err := db.Exec(statement).Error; err != nil {
			t.Fatal(err)
		}
	}
	return db
}

func bootstrapTestConfig() config.Config {
	return config.Config{
		FrontendOrganizationID: 1,
		FrontendLoginEmail:     "admin@example.test",
		FrontendLoginPassword:  "admin-test-password",
	}
}

func TestBootstrapOrganizationAccount(t *testing.T) {
	for _, existingAdmin := range []bool{false, true} {
		t.Run(fmt.Sprintf("existing_admin_%t", existingAdmin), func(t *testing.T) {
			db := bootstrapTestDB(t)
			cfg := bootstrapTestConfig()
			if existingAdmin {
				if err := EnsureBootstrapAuthData(context.Background(), db, cfg, nil); err != nil {
					t.Fatal(err)
				}
			}
			cfg.OrganizationLoginEmail = "  ORG@example.test "
			cfg.OrganizationLoginPassword = "org-test-password"
			if err := EnsureBootstrapAuthData(context.Background(), db, cfg, nil); err != nil {
				t.Fatal(err)
			}
			login := NewAuthLoginService(repositories.NewGormUserRepository(db), auth.SessionConfig{Secret: "test-secret", TTL: time.Hour})
			claims, token, err := login.Login("org@example.test", cfg.OrganizationLoginPassword, time.Now())
			if err != nil || token == "" || claims.Role != models.UserRoleOrganization || claims.OrganizationID != 1 {
				t.Fatalf("organization login failed: claims=%+v error=%v", claims, err)
			}
			cfg.OrganizationLoginPassword = "changed-password"
			if err := EnsureBootstrapAuthData(context.Background(), db, cfg, nil); err != nil {
				t.Fatal(err)
			}
			if _, _, err := login.Login("org@example.test", "org-test-password", time.Now()); err != nil {
				t.Fatalf("existing password was changed: %v", err)
			}
			if _, _, err := login.Login("org@example.test", "changed-password", time.Now()); err == nil {
				t.Fatal("restart unexpectedly reset password")
			}
			var count int64
			if err := db.Model(&models.User{}).Count(&count).Error; err != nil || count != 2 {
				t.Fatalf("expected two users, got %d: %v", count, err)
			}
		})
	}
}

func TestBootstrapOrganizationRequiresBothCredentials(t *testing.T) {
	for i, cfg := range []config.Config{
		{OrganizationLoginEmail: "org@example.test"},
		{OrganizationLoginPassword: "password"},
	} {
		t.Run(fmt.Sprint(i), func(t *testing.T) {
			db := bootstrapTestDB(t)
			if err := EnsureBootstrapAuthData(context.Background(), db, cfg, nil); err == nil {
				t.Fatal("expected error for incomplete credentials")
			}
			var count int64
			if err := db.Model(&models.User{}).Count(&count).Error; err != nil || count != 0 {
				t.Fatalf("unexpected users: %d, %v", count, err)
			}
		})
	}
}

func TestBootstrapOrganizationRejectsExistingDifferentAccount(t *testing.T) {
	db := bootstrapTestDB(t)
	cfg := bootstrapTestConfig()
	cfg.OrganizationLoginEmail = "ADMIN@example.test"
	cfg.OrganizationLoginPassword = "org-test-password"
	if err := EnsureBootstrapAuthData(context.Background(), db, cfg, nil); err == nil || !strings.Contains(err.Error(), "different account") {
		t.Fatalf("expected conflicting account error, got %v", err)
	}

	var count int64
	if err := db.Model(&models.User{}).Count(&count).Error; err != nil || count != 0 {
		t.Fatalf("transaction did not roll back: %d, %v", count, err)
	}
}

func TestBootstrapOrganizationRejectsAmbiguousEmail(t *testing.T) {
	db := bootstrapTestDB(t)
	cfg := bootstrapTestConfig()
	if err := EnsureBootstrapAuthData(context.Background(), db, cfg, nil); err != nil {
		t.Fatal(err)
	}
	if err := db.Exec("INSERT INTO users (organization_id, email, password_hash, role) VALUES (1, ?, ?, ?), (2, ?, ?, ?)",
		"org@example.test", "hash", "organization", "org@example.test", "hash", "organization").Error; err != nil {
		t.Fatal(err)
	}
	cfg.OrganizationLoginEmail = "org@example.test"
	cfg.OrganizationLoginPassword = "password"
	if err := EnsureBootstrapAuthData(context.Background(), db, cfg, nil); err == nil || !strings.Contains(err.Error(), "multiple accounts") {
		t.Fatalf("expected ambiguous account error, got %v", err)
	}
}
