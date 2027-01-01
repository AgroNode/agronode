package handlers

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"strconv"
	"time"

	"agronode/backend/internal/models"
	"agronode/backend/internal/repositories"
	"agronode/backend/internal/services"
	"agronode/backend/internal/tenancy"
	"github.com/gin-gonic/gin"
)

// AccountValidator returns services.ErrSessionRevoked when the session in the context may no longer be used.
type AccountValidator interface {
	ValidateSubscriberAccess(ctx context.Context) error
}

type AdminService interface {
	AccountValidator
	ListOrganizations(ctx context.Context) ([]repositories.OrganizationOverview, error)
	CreateOrganization(ctx context.Context, name string) (*models.Organization, error)
	RenameOrganization(ctx context.Context, id uint, name string) error
	DeleteOrganization(ctx context.Context, id uint) error
	ListUsers(ctx context.Context, organizationID uint) ([]models.User, error)
	CreateUser(ctx context.Context, organizationID uint, email, password string) (*models.User, error)
	SetPassword(ctx context.Context, userID uint, password string) error
	DeleteUser(ctx context.Context, userID uint) error
	MoveDevice(ctx context.Context, deviceID string, organizationID uint) error
	CreateLocation(ctx context.Context, level repositories.LocationLevel, parentID uint, name string) (uint, error)
	RenameLocation(ctx context.Context, level repositories.LocationLevel, id uint, name string) error
	DeleteLocation(ctx context.Context, level repositories.LocationLevel, id uint) error
	SetDeviceZone(ctx context.Context, deviceID string, zoneID *uint) error
	SetZoneBoundary(ctx context.Context, zoneID uint, corners [][]float64) error
}

type adminHandler struct {
	logger  *slog.Logger
	service AdminService
}

type adminOrganizationResponse struct {
	ID          uint   `json:"id"`
	Name        string `json:"name"`
	DeviceCount int64  `json:"deviceCount"`
	UserCount   int64  `json:"userCount"`
}

type adminUserResponse struct {
	ID        uint   `json:"id"`
	Email     string `json:"email"`
	Role      string `json:"role"`
	CreatedAt string `json:"createdAt"`
}

type nameRequest struct {
	Name string `json:"name" binding:"required"`
}

type createUserRequest struct {
	Email    string `json:"email" binding:"required"`
	Password string `json:"password" binding:"required"`
}

type passwordRequest struct {
	Password string `json:"password" binding:"required"`
}

type moveDeviceRequest struct {
	OrganizationID uint `json:"organizationId" binding:"required"`
}

// RegisterAdminRoutes mounts management of all organizations, for administrators only.
func RegisterAdminRoutes(api *gin.RouterGroup, logger *slog.Logger, service AdminService) {
	handler := &adminHandler{logger: logger, service: service}
	admin := api.Group("/admin", requireAdmin)
	admin.GET("/organizations", handler.listOrganizations)
	admin.POST("/organizations", handler.createOrganization)
	admin.PATCH("/organizations/:id", handler.renameOrganization)
	admin.DELETE("/organizations/:id", handler.deleteOrganization)
	admin.GET("/organizations/:id/users", handler.listUsers)
	admin.POST("/organizations/:id/users", handler.createUser)
	admin.PUT("/users/:id/password", handler.setPassword)
	admin.DELETE("/users/:id", handler.deleteUser)
	admin.PUT("/devices/:deviceId/organization", handler.moveDevice)
	registerAdminLocationRoutes(admin, handler)
}

func requireAdmin(ctx *gin.Context) {
	if role, ok := tenancy.UserRoleFromContext(ctx.Request.Context()); !ok || role != models.UserRoleAdmin {
		ctx.AbortWithStatusJSON(http.StatusForbidden, gin.H{"error": "administrator role is required"})
	}
}

func pathID(ctx *gin.Context) (uint, bool) {
	id, err := strconv.ParseUint(ctx.Param("id"), 10, 31)
	if err != nil || id == 0 {
		ctx.JSON(http.StatusBadRequest, gin.H{"error": "id must be a positive integer"})
		return 0, false
	}
	return uint(id), true
}

func bindJSON(ctx *gin.Context, target any) bool {
	if err := ctx.ShouldBindJSON(target); err != nil {
		ctx.JSON(http.StatusBadRequest, gin.H{"error": "invalid request payload"})
		return false
	}
	return true
}

func (handler *adminHandler) writeError(ctx *gin.Context, err error) {
	switch {
	case errors.Is(err, services.ErrAdminValidation), errors.Is(err, services.ErrDeviceValidation):
		ctx.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
	case errors.Is(err, repositories.ErrOrganizationNotFound), errors.Is(err, repositories.ErrUserNotFound), errors.Is(err, repositories.ErrDeviceNotFound),
		errors.Is(err, repositories.ErrLocationNotFound):
		ctx.JSON(http.StatusNotFound, gin.H{"error": err.Error()})
	case errors.Is(err, repositories.ErrOrganizationNameTaken), errors.Is(err, repositories.ErrOrganizationNotEmpty),
		errors.Is(err, repositories.ErrEmailTaken), errors.Is(err, repositories.ErrDeviceLinkedByRules),
		errors.Is(err, repositories.ErrLocationNameTaken), errors.Is(err, repositories.ErrLocationNotEmpty):
		ctx.JSON(http.StatusConflict, gin.H{"error": err.Error()})
	default:
		handler.logger.Error("admin request failed", "path", ctx.FullPath(), "error", err)
		ctx.JSON(http.StatusInternalServerError, gin.H{"error": "request failed"})
	}
}

// finish answers a change that returns no data.
func (handler *adminHandler) finish(ctx *gin.Context, err error) {
	if err != nil {
		handler.writeError(ctx, err)
		return
	}
	ctx.Status(http.StatusNoContent)
}

func (handler *adminHandler) listOrganizations(ctx *gin.Context) {
	organizations, err := handler.service.ListOrganizations(ctx.Request.Context())
	if err != nil {
		handler.writeError(ctx, err)
		return
	}
	responses := make([]adminOrganizationResponse, len(organizations))
	for i, organization := range organizations {
		responses[i] = adminOrganizationResponse(organization)
	}
	ctx.JSON(http.StatusOK, responses)
}

func (handler *adminHandler) createOrganization(ctx *gin.Context) {
	var req nameRequest
	if !bindJSON(ctx, &req) {
		return
	}
	organization, err := handler.service.CreateOrganization(ctx.Request.Context(), req.Name)
	if err != nil {
		handler.writeError(ctx, err)
		return
	}
	ctx.JSON(http.StatusCreated, adminOrganizationResponse{ID: organization.ID, Name: organization.Name})
}

func (handler *adminHandler) renameOrganization(ctx *gin.Context) {
	var req nameRequest
	id, ok := pathID(ctx)
	if !ok || !bindJSON(ctx, &req) {
		return
	}
	handler.finish(ctx, handler.service.RenameOrganization(ctx.Request.Context(), id, req.Name))
}

func (handler *adminHandler) deleteOrganization(ctx *gin.Context) {
	if id, ok := pathID(ctx); ok {
		handler.finish(ctx, handler.service.DeleteOrganization(ctx.Request.Context(), id))
	}
}

func toAdminUserResponse(user models.User) adminUserResponse {
	return adminUserResponse{ID: user.ID, Email: user.Email, Role: user.Role, CreatedAt: user.CreatedAt.Format(time.RFC3339)}
}

func (handler *adminHandler) listUsers(ctx *gin.Context) {
	id, ok := pathID(ctx)
	if !ok {
		return
	}
	users, err := handler.service.ListUsers(ctx.Request.Context(), id)
	if err != nil {
		handler.writeError(ctx, err)
		return
	}
	responses := make([]adminUserResponse, len(users))
	for i, user := range users {
		responses[i] = toAdminUserResponse(user)
	}
	ctx.JSON(http.StatusOK, responses)
}

func (handler *adminHandler) createUser(ctx *gin.Context) {
	var req createUserRequest
	id, ok := pathID(ctx)
	if !ok || !bindJSON(ctx, &req) {
		return
	}
	user, err := handler.service.CreateUser(ctx.Request.Context(), id, req.Email, req.Password)
	if err != nil {
		handler.writeError(ctx, err)
		return
	}
	ctx.JSON(http.StatusCreated, toAdminUserResponse(*user))
}

func (handler *adminHandler) setPassword(ctx *gin.Context) {
	var req passwordRequest
	id, ok := pathID(ctx)
	if !ok || !bindJSON(ctx, &req) {
		return
	}
	handler.finish(ctx, handler.service.SetPassword(ctx.Request.Context(), id, req.Password))
}

func (handler *adminHandler) deleteUser(ctx *gin.Context) {
	if id, ok := pathID(ctx); ok {
		handler.finish(ctx, handler.service.DeleteUser(ctx.Request.Context(), id))
	}
}

func (handler *adminHandler) moveDevice(ctx *gin.Context) {
	var req moveDeviceRequest
	if !bindJSON(ctx, &req) {
		return
	}
	handler.finish(ctx, handler.service.MoveDevice(ctx.Request.Context(), ctx.Param("deviceId"), req.OrganizationID))
}
