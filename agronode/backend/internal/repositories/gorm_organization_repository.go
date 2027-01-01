package repositories

import (
	"context"

	"agronode/backend/internal/models"
	"gorm.io/gorm"
)

type GormOrganizationRepository struct {
	database *gorm.DB
}

func NewGormOrganizationRepository(database *gorm.DB) *GormOrganizationRepository {
	return &GormOrganizationRepository{database: database}
}

func (repository *GormOrganizationRepository) List(ctx context.Context) ([]models.Organization, error) {
	query := repository.database.WithContext(ctx).Model(&models.Organization{})
	if organizationID, ok := organizationIDFromContext(ctx); ok {
		query = query.Where("id = ?", organizationID)
	}

	organizations := make([]models.Organization, 0)
	if err := query.Order("id ASC").Find(&organizations).Error; err != nil {
		return nil, err
	}

	return organizations, nil
}

func (repository *GormOrganizationRepository) ListLocations(ctx context.Context) (*Locations, error) {
	locations := &Locations{}
	for _, rows := range []any{&locations.Farms, &locations.Fields, &locations.Zones} {
		query := repository.database.WithContext(ctx)
		if organizationID, ok := organizationIDFromContext(ctx); ok {
			query = query.Where("organization_id = ?", organizationID)
		}
		if err := query.Order("name ASC, id ASC").Find(rows).Error; err != nil {
			return nil, err
		}
	}
	return locations, nil
}
