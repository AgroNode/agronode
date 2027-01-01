package handlers

import (
	"net/http"
	"strings"

	"agronode/backend/internal/repositories"
	"github.com/gin-gonic/gin"
)

type deviceZoneRequest struct {
	// Null takes the device out of its zone.
	ZoneID *uint `json:"zoneId"`
}

type zoneBoundaryRequest struct {
	// Null removes the zone from the map.
	Boundary [][]float64 `json:"boundary"`
}

func registerAdminLocationRoutes(admin *gin.RouterGroup, handler *adminHandler) {
	admin.POST("/organizations/:id/farms", handler.createLocation(repositories.FarmLevel))
	admin.POST("/farms/:id/fields", handler.createLocation(repositories.FieldLevel))
	admin.POST("/fields/:id/zones", handler.createLocation(repositories.ZoneLevel))
	for path, level := range map[string]repositories.LocationLevel{
		"/farms/:id": repositories.FarmLevel, "/fields/:id": repositories.FieldLevel, "/zones/:id": repositories.ZoneLevel,
	} {
		admin.PATCH(path, handler.renameLocation(level))
		admin.DELETE(path, handler.deleteLocation(level))
	}
	admin.PUT("/zones/:id/boundary", handler.setZoneBoundary)
	admin.PUT("/devices/:deviceId/zone", handler.setDeviceZone)
}

func (handler *adminHandler) createLocation(level repositories.LocationLevel) gin.HandlerFunc {
	return func(ctx *gin.Context) {
		var req nameRequest
		parentID, ok := pathID(ctx)
		if !ok || !bindJSON(ctx, &req) {
			return
		}
		id, err := handler.service.CreateLocation(ctx.Request.Context(), level, parentID, req.Name)
		if err != nil {
			handler.writeError(ctx, err)
			return
		}
		ctx.JSON(http.StatusCreated, gin.H{"id": id, "name": strings.TrimSpace(req.Name)})
	}
}

func (handler *adminHandler) renameLocation(level repositories.LocationLevel) gin.HandlerFunc {
	return func(ctx *gin.Context) {
		var req nameRequest
		id, ok := pathID(ctx)
		if !ok || !bindJSON(ctx, &req) {
			return
		}
		handler.finish(ctx, handler.service.RenameLocation(ctx.Request.Context(), level, id, req.Name))
	}
}

func (handler *adminHandler) deleteLocation(level repositories.LocationLevel) gin.HandlerFunc {
	return func(ctx *gin.Context) {
		if id, ok := pathID(ctx); ok {
			handler.finish(ctx, handler.service.DeleteLocation(ctx.Request.Context(), level, id))
		}
	}
}

func (handler *adminHandler) setDeviceZone(ctx *gin.Context) {
	var req deviceZoneRequest
	if !bindJSON(ctx, &req) {
		return
	}
	handler.finish(ctx, handler.service.SetDeviceZone(ctx.Request.Context(), ctx.Param("deviceId"), req.ZoneID))
}

func (handler *adminHandler) setZoneBoundary(ctx *gin.Context) {
	var req zoneBoundaryRequest
	id, ok := pathID(ctx)
	if !ok || !bindJSON(ctx, &req) {
		return
	}
	handler.finish(ctx, handler.service.SetZoneBoundary(ctx.Request.Context(), id, req.Boundary))
}
