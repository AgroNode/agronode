package handlers

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"strconv"
	"time"

	"agronode/backend/internal/models"
	"agronode/backend/internal/repositories"
	"agronode/backend/internal/services"
	"github.com/gin-gonic/gin"
)

type TelemetryQueryService interface {
	GetAllTelemetry(context.Context) ([]models.TelemetryReading, error)
	GetTelemetryByDeviceID(context.Context, string) ([]models.TelemetryReading, error)
	GetTelemetryByDeviceIDAndSensorID(context.Context, string, string) ([]models.TelemetryReading, error)
	GetTelemetryByDeviceIDWithDateFilter(context.Context, string, string, *time.Time, *time.Time) ([]models.TelemetryReading, error)
	GetTelemetryHistory(context.Context, string, string, string, *time.Time, *time.Time, int) ([]models.TelemetryReading, error)
	GetLatestTelemetryByDeviceID(context.Context, string) (models.TelemetryReading, error)
	GetOverview(context.Context) ([]repositories.DeviceOverview, error)
}

type telemetryHandler struct {
	logger     *slog.Logger
	service    TelemetryQueryService
	executions TriggerExecutionService
}

type telemetryResponse struct {
	DeviceID    string             `json:"deviceId"`
	SensorID    string             `json:"sensorId,omitempty"`
	Temperature *float64           `json:"temperature,omitempty"`
	Humidity    *float64           `json:"humidity,omitempty"`
	Sensors     map[string]float64 `json:"sensors,omitempty"`
	CreatedAt   string             `json:"createdAt"`
}

func RegisterTelemetryRoutes(api *gin.RouterGroup, logger *slog.Logger, service TelemetryQueryService) {
	handler := &telemetryHandler{logger: logger, service: service}

	api.GET("/overview", handler.getOverview)
	api.GET("/data", handler.getAllData)
	api.GET("/data/:deviceId", handler.getDataByDeviceID)
	api.GET("/data/:deviceId/aggregate", handler.getAggregatedData)
	if executionService, ok := service.(TriggerExecutionService); ok {
		handler.executions = executionService
		api.GET("/data/:deviceId/trigger-events", handler.getTriggerEvents)
	}
	api.GET("/data/:deviceId/:sensorId", handler.getDataByDeviceAndSensorID)
	api.GET("/latest/:deviceId", handler.getLatestByDeviceID)
}

func (handler *telemetryHandler) getAllData(context *gin.Context) {
	requestContext, err := requestContextWithOrganizationScope(context)
	if err != nil {
		if handler.logger != nil {
			handler.logger.Warn("get all telemetry rejected", "error", err)
		}
		context.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	readings, err := handler.service.GetAllTelemetry(requestContext)
	if err != nil {
		handler.logger.Error("get all telemetry failed", "error", err)
		context.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch telemetry"})
		return
	}

	if handler.logger != nil {
		handler.logger.Debug("get all telemetry succeeded", "count", len(readings))
	}
	context.JSON(http.StatusOK, toTelemetryResponses(readings))
}

type historyFilter struct {
	period string // hour, day, week, month, year, custom
	start  *time.Time
	end    *time.Time
	limit  int
}

func parseHistoryFilter(context *gin.Context) (historyFilter, error) {
	filter := historyFilter{period: context.Query("period")}

	for name, target := range map[string]**time.Time{"startDate": &filter.start, "endDate": &filter.end} {
		value := context.Query(name)
		if value == "" {
			continue
		}
		parsed, err := time.Parse(time.RFC3339, value)
		if err != nil {
			return historyFilter{}, fmt.Errorf("invalid %s format, use RFC3339", name)
		}
		*target = &parsed
	}

	if value := context.Query("limit"); value != "" {
		limit, err := strconv.Atoi(value)
		if err != nil || limit < 1 {
			return historyFilter{}, errors.New("invalid limit, use a positive integer")
		}
		filter.limit = limit
	}

	return filter, nil
}

func (handler *telemetryHandler) getDataByDeviceID(context *gin.Context) {
	deviceID := context.Param("deviceId")
	requestContext, err := requestContextWithOrganizationScope(context)
	if err != nil {
		if handler.logger != nil {
			handler.logger.Warn("get telemetry by device rejected", "deviceId", deviceID, "error", err)
		}
		context.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	filter, err := parseHistoryFilter(context)
	if err != nil {
		if handler.logger != nil {
			handler.logger.Warn("invalid telemetry filter", "deviceId", deviceID, "error", err)
		}
		context.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	readings, serviceErr := handler.service.GetTelemetryHistory(requestContext, deviceID, "", filter.period, filter.start, filter.end, filter.limit)
	if serviceErr != nil {
		handler.logger.Error("get telemetry by device failed", "deviceId", deviceID, "error", serviceErr)
		if errors.Is(serviceErr, services.ErrValidation) {
			context.JSON(http.StatusBadRequest, gin.H{"error": serviceErr.Error()})
			return
		}

		context.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch telemetry"})
		return
	}

	if handler.logger != nil {
		handler.logger.Debug("get telemetry by device succeeded", "deviceId", deviceID, "count", len(readings), "period", filter.period)
	}
	context.JSON(http.StatusOK, toTelemetryResponses(readings))
}

func (handler *telemetryHandler) getDataByDeviceAndSensorID(context *gin.Context) {
	deviceID := context.Param("deviceId")
	sensorID := context.Param("sensorId")
	requestContext, err := requestContextWithOrganizationScope(context)
	if err != nil {
		if handler.logger != nil {
			handler.logger.Warn("get telemetry by device and sensor rejected", "deviceId", deviceID, "sensorId", sensorID, "error", err)
		}
		context.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	filter, err := parseHistoryFilter(context)
	if err != nil {
		if handler.logger != nil {
			handler.logger.Warn("invalid telemetry filter", "deviceId", deviceID, "sensorId", sensorID, "error", err)
		}
		context.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	readings, serviceErr := handler.service.GetTelemetryHistory(requestContext, deviceID, sensorID, filter.period, filter.start, filter.end, filter.limit)
	if serviceErr != nil {
		handler.logger.Error("get telemetry by device and sensor failed", "deviceId", deviceID, "sensorId", sensorID, "error", serviceErr)
		if errors.Is(serviceErr, services.ErrValidation) {
			context.JSON(http.StatusBadRequest, gin.H{"error": serviceErr.Error()})
			return
		}

		context.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch telemetry"})
		return
	}

	if handler.logger != nil {
		handler.logger.Debug("get telemetry by device and sensor succeeded", "deviceId", deviceID, "sensorId", sensorID, "count", len(readings))
	}
	context.JSON(http.StatusOK, toTelemetryResponses(readings))
}

func (handler *telemetryHandler) getLatestByDeviceID(context *gin.Context) {
	deviceID := context.Param("deviceId")
	requestContext, err := requestContextWithOrganizationScope(context)
	if err != nil {
		if handler.logger != nil {
			handler.logger.Warn("get latest telemetry rejected", "deviceId", deviceID, "error", err)
		}
		context.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	reading, err := handler.service.GetLatestTelemetryByDeviceID(requestContext, deviceID)
	if err != nil {
		if errors.Is(err, repositories.ErrNotFound) {
			if handler.logger != nil {
				handler.logger.Warn("latest telemetry not found", "deviceId", deviceID)
			}
			context.JSON(http.StatusNotFound, gin.H{"error": "telemetry not found"})
			return
		}

		if errors.Is(err, services.ErrValidation) {
			context.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}

		handler.logger.Error("get latest telemetry failed", "deviceId", deviceID, "error", err)
		context.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch telemetry"})
		return
	}

	if handler.logger != nil {
		handler.logger.Debug("get latest telemetry succeeded", "deviceId", deviceID, "sensorId", reading.SensorID)
	}
	context.JSON(http.StatusOK, toTelemetryResponse(reading))
}

func toTelemetryResponses(readings []models.TelemetryReading) []telemetryResponse {
	responses := make([]telemetryResponse, 0, len(readings))
	for _, reading := range readings {
		responses = append(responses, toTelemetryResponse(reading))
	}

	return responses
}

func toTelemetryResponse(reading models.TelemetryReading) telemetryResponse {
	createdAt := reading.CreatedAt.UTC().Format(time.RFC3339)
	temperature, humidity := resolveTelemetryValues(reading)

	return telemetryResponse{
		DeviceID:    reading.DeviceID,
		SensorID:    reading.SensorID,
		Temperature: temperature,
		Humidity:    humidity,
		Sensors:     reading.Sensors,
		CreatedAt:   createdAt,
	}
}

func resolveTelemetryValues(reading models.TelemetryReading) (*float64, *float64) {
	if value, ok := telemetryValueForKeys(reading, "temperature", "dht11-temp"); ok {
		return &value, telemetryHumidityValue(reading)
	}

	return nil, telemetryHumidityValue(reading)
}

func telemetryHumidityValue(reading models.TelemetryReading) *float64 {
	if value, ok := telemetryValueForKeys(reading, "humidity", "humidity_dht11", "dht11-humidity"); ok {
		return &value
	}

	return nil
}

func telemetryValueForKeys(reading models.TelemetryReading, keys ...string) (float64, bool) {
	if len(reading.Sensors) > 0 {
		for _, key := range keys {
			if value, ok := reading.Sensors[key]; ok {
				return value, true
			}
		}
	}

	for _, key := range keys {
		if reading.SensorID != key {
			continue
		}

		switch key {
		case "temperature", "dht11-temp":
			return reading.Temperature, true
		case "humidity", "humidity_dht11", "dht11-humidity":
			return reading.Humidity, true
		}
	}

	if reading.SensorID == "" {
		for _, key := range keys {
			switch key {
			case "temperature":
				return reading.Temperature, true
			case "humidity":
				return reading.Humidity, true
			}
		}
	}

	return 0, false
}

type deviceOverviewResponse struct {
	DeviceID string                   `json:"deviceId"`
	ZoneID   *uint                    `json:"zoneId,omitempty"`
	Status   string                   `json:"status"`
	GPS      *models.Position         `json:"gps,omitempty"`
	Sensors  []sensorOverviewResponse `json:"sensors"`
}

type sensorOverviewResponse struct {
	SensorID string     `json:"sensorId"`
	Value    *float64   `json:"value,omitempty"`
	At       *time.Time `json:"at,omitempty"`
	Min      *float64   `json:"min,omitempty"`
	Max      *float64   `json:"max,omitempty"`
}

// getOverview returns the last value and the limits of every sensor of every device.
func (handler *telemetryHandler) getOverview(context *gin.Context) {
	requestContext, err := requestContextWithOrganizationScope(context)
	if err != nil {
		context.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	devices, err := handler.service.GetOverview(requestContext)
	if err != nil {
		handler.logger.Error("get overview failed", "error", err)
		context.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch overview"})
		return
	}

	responses := make([]deviceOverviewResponse, len(devices))
	for i, device := range devices {
		responses[i] = deviceOverviewResponse{DeviceID: device.DeviceID, ZoneID: device.ZoneID, Status: device.Status, GPS: device.GPS, Sensors: make([]sensorOverviewResponse, len(device.Sensors))}
		for j, sensor := range device.Sensors {
			responses[i].Sensors[j] = sensorOverviewResponse(sensor)
		}
	}
	context.JSON(http.StatusOK, responses)
}
