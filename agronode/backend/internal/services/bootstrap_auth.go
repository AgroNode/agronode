package services

import (
	"context"
	"fmt"
	"log/slog"
	"strings"

	"agronode/backend/internal/auth"
	"agronode/backend/internal/config"
	"agronode/backend/internal/models"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

func EnsureBootstrapAuthData(ctx context.Context, db *gorm.DB, cfg config.Config, logger *slog.Logger) error {
	orgEmail := strings.ToLower(strings.TrimSpace(cfg.OrganizationLoginEmail))
	orgPassword := cfg.OrganizationLoginPassword
	if (orgEmail == "") != (strings.TrimSpace(orgPassword) == "") {
		return fmt.Errorf("ORGANIZATION_LOGIN_EMAIL and ORGANIZATION_LOGIN_PASSWORD must both be set")
	}

	var createdAdmin, createdOrganization bool
	err := db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var userCount int64
		if err := tx.Model(&models.User{}).Count(&userCount).Error; err != nil {
			return err
		}
		if userCount > 0 && orgEmail == "" {
			return nil
		}

		organization := models.Organization{
			ID:   cfg.FrontendOrganizationID,
			Name: "AgroNode",
			Slug: "default",
		}
		if err := tx.FirstOrCreate(&organization, models.Organization{ID: cfg.FrontendOrganizationID}).Error; err != nil {
			return fmt.Errorf("ensure bootstrap organization: %w", err)
		}

		if userCount == 0 {
			passwordHash, err := auth.HashPassword(cfg.FrontendLoginPassword)
			if err != nil {
				return err
			}

			admin := models.User{
				OrganizationID: organization.ID,
				Email:          strings.ToLower(strings.TrimSpace(cfg.FrontendLoginEmail)),
				FullName:       "Admin",
				PasswordHash:   passwordHash,
				Role:           models.UserRoleAdmin,
			}
			if err := tx.Create(&admin).Error; err != nil {
				return fmt.Errorf("create bootstrap user: %w", err)
			}
			createdAdmin = true
		}

		if orgEmail == "" {
			return nil
		}

		var matches []models.User
		if err := tx.Where("LOWER(email) = ?", orgEmail).Limit(2).Find(&matches).Error; err != nil {
			return fmt.Errorf("find organization bootstrap user: %w", err)
		}
		if len(matches) > 1 {
			return fmt.Errorf("organization bootstrap email matches multiple accounts")
		}
		if len(matches) == 1 {
			existing := matches[0]
			if existing.Role != models.UserRoleOrganization || existing.OrganizationID != organization.ID {
				return fmt.Errorf("organization bootstrap email belongs to a different account")
			}
			return nil
		}

		passwordHash, err := auth.HashPassword(orgPassword)
		if err != nil {
			return fmt.Errorf("hash organization bootstrap password: %w", err)
		}
		user := models.User{
			OrganizationID: organization.ID,
			Email:          orgEmail,
			FullName:       "Organization",
			PasswordHash:   passwordHash,
			Role:           models.UserRoleOrganization,
		}
		result := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&user)
		if result.Error != nil {
			return fmt.Errorf("create organization bootstrap user: %w", result.Error)
		}
		matches = nil
		if err := tx.Where("LOWER(email) = ?", orgEmail).Limit(2).Find(&matches).Error; err != nil {
			return fmt.Errorf("reload organization bootstrap user: %w", err)
		}
		if len(matches) > 1 {
			return fmt.Errorf("organization bootstrap email matches multiple accounts")
		}
		if len(matches) == 0 {
			return fmt.Errorf("organization bootstrap user not found after insert")
		}
		if matches[0].Role != models.UserRoleOrganization || matches[0].OrganizationID != organization.ID {
			return fmt.Errorf("organization bootstrap email belongs to a different account")
		}
		createdOrganization = result.RowsAffected > 0
		return nil
	})
	if err != nil {
		return err
	}
	if logger != nil && createdAdmin {
		logger.Info("bootstrap auth user created", "email", strings.ToLower(strings.TrimSpace(cfg.FrontendLoginEmail)), "organizationId", cfg.FrontendOrganizationID)
	}
	if logger != nil && createdOrganization {
		logger.Info("organization bootstrap user created", "email", orgEmail, "organizationId", cfg.FrontendOrganizationID)
	}

	return nil
}
