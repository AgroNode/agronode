package handlers

import (
	"context"
	"log/slog"
	"net/http"

	"agronode/backend/internal/models"
	"agronode/backend/internal/repositories"
	"github.com/gin-gonic/gin"
)

type OrganizationService interface {
	ListOrganizations(ctx context.Context) ([]models.Organization, error)
	ListLocations(ctx context.Context) (*repositories.Locations, error)
}

type organizationHandler struct {
	logger  *slog.Logger
	service OrganizationService
}

type organizationResponse struct {
	ID        uint   `json:"id"`
	Name      string `json:"name"`
	Slug      string `json:"slug,omitempty"`
	CreatedAt string `json:"createdAt"`
	UpdatedAt string `json:"updatedAt"`
}

func RegisterOrganizationRoutes(api *gin.RouterGroup, logger *slog.Logger, service OrganizationService) {
	handler := &organizationHandler{logger: logger, service: service}
	api.GET("/organizations", handler.listOrganizations)
	api.GET("/locations", handler.listLocations)
}

func (handler *organizationHandler) listOrganizations(ctx *gin.Context) {
	requestContext, err := requestContextWithOrganizationScope(ctx)
	if err != nil {
		if handler.logger != nil {
			handler.logger.Warn("list organizations rejected", "error", err)
		}
		ctx.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	organizations, err := handler.service.ListOrganizations(requestContext)
	if err != nil {
		handler.logger.Error("list organizations failed", "error", err)
		ctx.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch organizations"})
		return
	}

	if handler.logger != nil {
		handler.logger.Debug("list organizations succeeded", "count", len(organizations))
	}
	responses := make([]organizationResponse, len(organizations))
	for i, organization := range organizations {
		responses[i] = organizationResponse{
			ID:        organization.ID,
			Name:      organization.Name,
			Slug:      organization.Slug,
			CreatedAt: organization.CreatedAt.Format("2006-01-02T15:04:05Z07:00"),
			UpdatedAt: organization.UpdatedAt.Format("2006-01-02T15:04:05Z07:00"),
		}
	}

	ctx.JSON(http.StatusOK, responses)
}

type farmResponse struct {
	ID             uint            `json:"id"`
	OrganizationID uint            `json:"organizationId"`
	Name           string          `json:"name"`
	Fields         []fieldResponse `json:"fields"`
}

type fieldResponse struct {
	ID    uint           `json:"id"`
	Name  string         `json:"name"`
	Zones []zoneResponse `json:"zones"`
}

type zoneResponse struct {
	ID       uint         `json:"id"`
	Name     string       `json:"name"`
	Boundary [][2]float64 `json:"boundary,omitempty"`
}

// listLocations returns farms with their fields and zones.
func (handler *organizationHandler) listLocations(ctx *gin.Context) {
	requestContext, err := requestContextWithOrganizationScope(ctx)
	if err != nil {
		ctx.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	locations, err := handler.service.ListLocations(requestContext)
	if err != nil {
		handler.logger.Error("list locations failed", "error", err)
		ctx.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch locations"})
		return
	}

	zones := make(map[uint][]zoneResponse)
	for _, zone := range locations.Zones {
		zones[zone.FieldID] = append(zones[zone.FieldID], zoneResponse{ID: zone.ID, Name: zone.Name, Boundary: zone.Boundary})
	}
	fields := make(map[uint][]fieldResponse)
	for _, field := range locations.Fields {
		if field.FarmID == nil {
			continue
		}
		response := fieldResponse{ID: field.ID, Name: field.Name, Zones: zones[field.ID]}
		if response.Zones == nil {
			response.Zones = []zoneResponse{}
		}
		fields[*field.FarmID] = append(fields[*field.FarmID], response)
	}
	responses := make([]farmResponse, len(locations.Farms))
	for i, farm := range locations.Farms {
		responses[i] = farmResponse{ID: farm.ID, OrganizationID: farm.OrganizationID, Name: farm.Name, Fields: fields[farm.ID]}
		if responses[i].Fields == nil {
			responses[i].Fields = []fieldResponse{}
		}
	}
	ctx.JSON(http.StatusOK, responses)
}
