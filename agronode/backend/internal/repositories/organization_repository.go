package repositories

import (
	"context"

	"agronode/backend/internal/models"
)

// Locations holds the farms, fields and zones of the organizations in scope, each ordered by name.
type Locations struct {
	Farms  []models.Farm
	Fields []models.Field
	Zones  []models.Zone
}

type OrganizationRepository interface {
	List(ctx context.Context) ([]models.Organization, error)
	ListLocations(ctx context.Context) (*Locations, error)
}
