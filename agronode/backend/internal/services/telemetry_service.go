package services

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"strings"
	"sync"
	"time"

	"agronode/backend/internal/application/ports/outbound"
	"agronode/backend/internal/application/usecases/telemetry"
	domaintelemetry "agronode/backend/internal/domain/telemetry"
	domaintrigger "agronode/backend/internal/domain/trigger"
	"agronode/backend/internal/fuzzy"
	"agronode/backend/internal/models"
	"agronode/backend/internal/repositories"
)

type TelemetryService struct {
	repository             repositories.TelemetryRepository
	triggerRepository      repositories.TriggerRepository
	sensorRepository       repositories.SensorRepository
	devices                DeviceLookup
	logger                 *slog.Logger
	broadcaster            TelemetryBroadcaster
	triggerPublisher       outbound.ActivationPublisher
	presenceUpdater        DevicePresenceUpdater
	sensorDiscoveryUpdater DeviceSensorDiscoveryUpdater
	metadataUpdater        DeviceMetadataUpdater
	ingestor               *telemetry.Ingest
	httpClient             *http.Client
	triggers               map[string]map[string]models.SensorTrigger
	triggerState           map[string]map[string]sensorTriggerState
	triggerMutex           sync.RWMutex
	// triggerChangeMutex keeps the stored triggers and the cache in the same order of changes.
	triggerChangeMutex sync.Mutex
	// recentValues holds the last value of every sensor by device, because devices may send each sensor in its own message.
	recentValues      map[string]map[string]sensorValue
	recentValuesMutex sync.Mutex
}

var ErrValidation = domaintelemetry.ErrInvalidReading

type TelemetryBroadcaster interface {
	Publish(models.TelemetryReading)
}

type DeviceMetadataUpdater interface {
	UpdateMetadataFromTelemetry(ctx context.Context, deviceID string, meta *models.DeviceMeta) error
}

type sensorValue struct {
	value float64
	at    time.Time
}

// recentValueWindow limits how far apart readings may be to be combined in one fuzzy rule.
// The frontend preview uses the same limit (RECENT_VALUE_WINDOW_MS).
const recentValueWindow = 5 * time.Minute

type sensorTriggerState struct {
	MinActive bool
	MaxActive bool
}

func NewTelemetryService(repository repositories.TelemetryRepository, logger *slog.Logger) *TelemetryService {
	return &TelemetryService{
		repository:   repository,
		logger:       logger,
		httpClient:   &http.Client{Timeout: 5 * time.Second},
		triggers:     make(map[string]map[string]models.SensorTrigger),
		triggerState: make(map[string]map[string]sensorTriggerState),
		recentValues: make(map[string]map[string]sensorValue),
	}
}

func NewTelemetryServiceWithIngest(repository repositories.TelemetryRepository, ingestor *telemetry.Ingest, logger *slog.Logger) *TelemetryService {
	service := NewTelemetryService(repository, logger)
	service.ingestor = ingestor
	return service
}

func (service *TelemetryService) SetBroadcaster(broadcaster TelemetryBroadcaster) {
	service.broadcaster = broadcaster
}

func (service *TelemetryService) SetPresenceUpdater(updater DevicePresenceUpdater) {
	service.presenceUpdater = updater
}

func (service *TelemetryService) SetSensorDiscoveryUpdater(updater DeviceSensorDiscoveryUpdater) {
	service.sensorDiscoveryUpdater = updater
}

func (service *TelemetryService) SetMetadataUpdater(updater DeviceMetadataUpdater) {
	service.metadataUpdater = updater
}

func (service *TelemetryService) SetTriggerPublisher(publisher outbound.ActivationPublisher) {
	service.triggerPublisher = publisher
}

func (service *TelemetryService) SetTriggerRepository(repository repositories.TriggerRepository) {
	service.triggerRepository = repository
}

func (service *TelemetryService) SetHTTPClient(client *http.Client) {
	service.httpClient = client
}

// SetSensorRepository sets the optional sensor repository used to persist trigger sensors.
func (service *TelemetryService) SetSensorRepository(repository repositories.SensorRepository) {
	service.sensorRepository = repository
}

// SetDeviceLookup sets the lookup used to check device ownership when configuring triggers.
func (service *TelemetryService) SetDeviceLookup(devices DeviceLookup) {
	service.devices = devices
}

func (service *TelemetryService) SetSensorTrigger(ctx context.Context, deviceID, sensorID string, trigger models.SensorTrigger) error {
	trimmedDeviceID := strings.TrimSpace(deviceID)
	if trimmedDeviceID == "" {
		return fmt.Errorf("%w: device id is required", ErrValidation)
	}

	trimmedSensorID := strings.TrimSpace(sensorID)
	if trimmedSensorID == "" {
		return fmt.Errorf("%w: sensor id is required", ErrValidation)
	}

	if err := domaintrigger.ValidateThresholds(trigger.Min, trigger.Max); err != nil {
		return fmt.Errorf("%w: %v", ErrValidation, err)
	}

	if strings.TrimSpace(trigger.TargetDeviceID) == "" {
		trigger.TargetDeviceID = trimmedDeviceID
	} else {
		trigger.TargetDeviceID = strings.TrimSpace(trigger.TargetDeviceID)
	}

	// validate fuzzy config if present
	if len(trigger.FuzzyConfig) > 0 {
		if err := validateFuzzyConfig(trigger.FuzzyConfig); err != nil {
			return err
		}
	}

	// Check both devices before anything is stored.
	if err := ensureDeviceAccess(ctx, service.devices, trimmedDeviceID); err != nil {
		return err
	}
	if trigger.TargetDeviceID != trimmedDeviceID {
		if err := ensureDeviceAccess(ctx, service.devices, trigger.TargetDeviceID); err != nil {
			return err
		}
	}

	service.triggerChangeMutex.Lock()
	defer service.triggerChangeMutex.Unlock()
	if err := service.ensureTriggersLoaded(ctx, trimmedDeviceID); err != nil {
		return err
	}

	// An update of the limits alone keeps the fuzzy rules. The repository leaves the stored ones untouched.
	active := trigger
	if len(active.FuzzyConfig) == 0 {
		service.triggerMutex.RLock()
		active.FuzzyConfig = service.triggers[trimmedDeviceID][trimmedSensorID].FuzzyConfig
		service.triggerMutex.RUnlock()
	}
	if active.Min == nil && active.Max == nil && len(active.FuzzyConfig) == 0 {
		return fmt.Errorf("%w: at least one threshold or fuzzyConfig is required", ErrValidation)
	}

	return service.storeTrigger(ctx, trimmedDeviceID, trimmedSensorID, trigger, active, false)
}

// SetFuzzyConfig replaces only the fuzzy rules. The limits and the target stay as they are at the
// moment of the change; newTriggerTarget is used when the sensor has no trigger yet.
func (service *TelemetryService) SetFuzzyConfig(ctx context.Context, deviceID, sensorID string, config json.RawMessage, newTriggerTarget string) (models.SensorTrigger, error) {
	trimmedDeviceID := strings.TrimSpace(deviceID)
	if trimmedDeviceID == "" {
		return models.SensorTrigger{}, fmt.Errorf("%w: device id is required", ErrValidation)
	}

	trimmedSensorID := strings.TrimSpace(sensorID)
	if trimmedSensorID == "" {
		return models.SensorTrigger{}, fmt.Errorf("%w: sensor id is required", ErrValidation)
	}

	if err := validateFuzzyConfig(config); err != nil {
		return models.SensorTrigger{}, err
	}
	if err := ensureDeviceAccess(ctx, service.devices, trimmedDeviceID); err != nil {
		return models.SensorTrigger{}, err
	}

	service.triggerChangeMutex.Lock()
	defer service.triggerChangeMutex.Unlock()
	if err := service.ensureTriggersLoaded(ctx, trimmedDeviceID); err != nil {
		return models.SensorTrigger{}, err
	}

	service.triggerMutex.RLock()
	trigger, exists := service.triggers[trimmedDeviceID][trimmedSensorID]
	service.triggerMutex.RUnlock()
	if !exists {
		trigger = models.SensorTrigger{TargetDeviceID: newTriggerTarget}
	}
	trigger = normalizeTriggerTarget(trimmedDeviceID, trigger)
	// An administrator may have pointed the existing trigger at a device of another organization.
	if trigger.TargetDeviceID != trimmedDeviceID {
		if err := ensureDeviceAccess(ctx, service.devices, trigger.TargetDeviceID); err != nil {
			return models.SensorTrigger{}, err
		}
	}
	trigger.FuzzyConfig = config

	if err := service.storeTrigger(ctx, trimmedDeviceID, trimmedSensorID, trigger, trigger, true); err != nil {
		return models.SensorTrigger{}, err
	}
	return trigger, nil
}

func validateFuzzyConfig(config json.RawMessage) error {
	var trigger fuzzy.FuzzyTrigger
	if err := json.Unmarshal(config, &trigger); err != nil {
		return fmt.Errorf("%w: fuzzyConfig invalid json", ErrValidation)
	}
	if err := fuzzy.ValidateFuzzyTrigger(trigger); err != nil {
		return fmt.Errorf("%w: %v", ErrValidation, err)
	}
	return nil
}

// storeTrigger writes trigger to the database and makes active the one that is evaluated.
// keepLimitState is for changes that leave the limits alone: an active limit alarm is then not sent again.
// The caller holds triggerChangeMutex.
func (service *TelemetryService) storeTrigger(ctx context.Context, trimmedDeviceID, trimmedSensorID string, trigger, active models.SensorTrigger, keepLimitState bool) error {
	if service.sensorRepository != nil {
		if err := service.sensorRepository.Upsert(ctx, trimmedDeviceID, trimmedSensorID); err != nil {
			return err
		}
	}

	if service.triggerRepository != nil {
		if err := service.triggerRepository.Upsert(ctx, trimmedDeviceID, trimmedSensorID, trigger); err != nil {
			return err
		}
	}

	service.triggerMutex.Lock()
	defer service.triggerMutex.Unlock()

	if service.triggers[trimmedDeviceID] == nil {
		service.triggers[trimmedDeviceID] = make(map[string]models.SensorTrigger)
	}
	service.triggers[trimmedDeviceID][trimmedSensorID] = active

	if service.triggerState[trimmedDeviceID] == nil {
		service.triggerState[trimmedDeviceID] = make(map[string]sensorTriggerState)
	}
	if !keepLimitState {
		service.triggerState[trimmedDeviceID][trimmedSensorID] = sensorTriggerState{}
	}

	if service.logger != nil {
		service.logger.Info("sensor trigger configured", "deviceId", trimmedDeviceID, "sensorId", trimmedSensorID, "min", trigger.Min, "max", trigger.Max)
	}

	return nil
}

func (service *TelemetryService) GetSensorTrigger(ctx context.Context, deviceID, sensorID string) (models.SensorTrigger, error) {
	trimmedDeviceID := strings.TrimSpace(deviceID)
	if trimmedDeviceID == "" {
		return models.SensorTrigger{}, fmt.Errorf("%w: device id is required", ErrValidation)
	}

	trimmedSensorID := strings.TrimSpace(sensorID)
	if trimmedSensorID == "" {
		return models.SensorTrigger{}, fmt.Errorf("%w: sensor id is required", ErrValidation)
	}

	// The cache below is shared by all organizations.
	if err := ensureDeviceAccess(ctx, service.devices, trimmedDeviceID); err != nil {
		if errors.Is(err, repositories.ErrDeviceNotFound) {
			return models.SensorTrigger{}, repositories.ErrNotFound
		}
		return models.SensorTrigger{}, err
	}

	service.triggerMutex.RLock()
	deviceTriggers, exists := service.triggers[trimmedDeviceID]
	if exists {
		trigger, triggerExists := deviceTriggers[trimmedSensorID]
		service.triggerMutex.RUnlock()
		if triggerExists {
			return trigger, nil
		}

		return models.SensorTrigger{}, repositories.ErrNotFound
	}
	service.triggerMutex.RUnlock()

	if err := service.loadDeviceTriggers(ctx, trimmedDeviceID); err != nil {
		return models.SensorTrigger{}, err
	}

	service.triggerMutex.RLock()
	deviceTriggers = service.triggers[trimmedDeviceID]
	if deviceTriggers == nil {
		service.triggerMutex.RUnlock()
		return models.SensorTrigger{}, repositories.ErrNotFound
	}

	trigger, triggerExists := deviceTriggers[trimmedSensorID]
	service.triggerMutex.RUnlock()
	if !triggerExists {
		return models.SensorTrigger{}, repositories.ErrNotFound
	}

	return trigger, nil
}

func (service *TelemetryService) ListSensorTriggers(ctx context.Context, deviceID string) (map[string]models.SensorTrigger, error) {
	trimmedDeviceID := strings.TrimSpace(deviceID)
	if trimmedDeviceID == "" {
		return nil, fmt.Errorf("%w: device id is required", ErrValidation)
	}

	// The cache below is shared by all organizations.
	if err := ensureDeviceAccess(ctx, service.devices, trimmedDeviceID); err != nil {
		if errors.Is(err, repositories.ErrDeviceNotFound) {
			return map[string]models.SensorTrigger{}, nil
		}
		return nil, err
	}

	service.triggerMutex.RLock()
	deviceTriggers, exists := service.triggers[trimmedDeviceID]
	if exists {
		defer service.triggerMutex.RUnlock()
		clonedTriggers := make(map[string]models.SensorTrigger, len(deviceTriggers))
		for sensor, trigger := range deviceTriggers {
			clonedTriggers[sensor] = trigger
		}

		return clonedTriggers, nil
	}
	service.triggerMutex.RUnlock()

	if err := service.loadDeviceTriggers(ctx, trimmedDeviceID); err != nil {
		if errors.Is(err, repositories.ErrNotFound) {
			return map[string]models.SensorTrigger{}, nil
		}

		return nil, err
	}

	service.triggerMutex.RLock()
	defer service.triggerMutex.RUnlock()
	deviceTriggers = service.triggers[trimmedDeviceID]
	if deviceTriggers == nil {
		return map[string]models.SensorTrigger{}, nil
	}

	clonedTriggers := make(map[string]models.SensorTrigger, len(deviceTriggers))
	for sensor, trigger := range deviceTriggers {
		clonedTriggers[sensor] = trigger
	}

	return clonedTriggers, nil
}

func (service *TelemetryService) DeleteSensorTrigger(ctx context.Context, deviceID, sensorID string) error {
	trimmedDeviceID := strings.TrimSpace(deviceID)
	if trimmedDeviceID == "" {
		return fmt.Errorf("%w: device id is required", ErrValidation)
	}

	trimmedSensorID := strings.TrimSpace(sensorID)
	if trimmedSensorID == "" {
		return fmt.Errorf("%w: sensor id is required", ErrValidation)
	}

	if err := ensureDeviceAccess(ctx, service.devices, trimmedDeviceID); err != nil {
		if errors.Is(err, repositories.ErrDeviceNotFound) {
			return repositories.ErrNotFound
		}
		return err
	}

	service.triggerChangeMutex.Lock()
	defer service.triggerChangeMutex.Unlock()
	if err := service.ensureTriggersLoaded(ctx, trimmedDeviceID); err != nil {
		return err
	}

	if service.triggerRepository != nil {
		if err := service.triggerRepository.DeleteByDeviceAndSensor(ctx, trimmedDeviceID, trimmedSensorID); err != nil {
			return err
		}
	}

	service.triggerMutex.Lock()
	defer service.triggerMutex.Unlock()

	if service.triggers[trimmedDeviceID] != nil {
		delete(service.triggers[trimmedDeviceID], trimmedSensorID)
	}

	if service.triggerState[trimmedDeviceID] != nil {
		delete(service.triggerState[trimmedDeviceID], trimmedSensorID)
	}

	if service.logger != nil {
		service.logger.Info("sensor trigger deleted", "deviceId", trimmedDeviceID, "sensorId", trimmedSensorID)
	}

	return nil
}

func (service *TelemetryService) ProcessTelemetry(context context.Context, reading models.TelemetryReading) error {
	if service.repository == nil && service.ingestor == nil {
		return errors.New("telemetry repository is not configured")
	}

	if err := validateTelemetryReading(reading); err != nil {
		return err
	}

	resolvedSensorID := resolveTelemetrySensorID(reading)
	if resolvedSensorID == "" {
		return fmt.Errorf("%w: sensor id is required", ErrValidation)
	}
	reading.SensorID = resolvedSensorID

	if service.ingestor != nil {
		if err := service.ingestor.Execute(context, toDomainReading(reading)); err != nil {
			return err
		}
	} else {
		if service.sensorRepository != nil {
			if err := service.sensorRepository.Upsert(context, strings.TrimSpace(reading.DeviceID), resolvedSensorID); err != nil {
				return err
			}
		}

		if err := service.repository.Save(context, reading); err != nil {
			return err
		}
	}

	if service.broadcaster != nil {
		service.broadcaster.Publish(reading)
	}

	service.evaluateSensorTriggers(context, reading)

	return nil
}

func resolveTelemetrySensorID(reading models.TelemetryReading) string {
	trimmedSensorID := strings.TrimSpace(reading.SensorID)
	if trimmedSensorID != "" {
		return trimmedSensorID
	}

	if len(reading.Sensors) != 1 {
		return ""
	}

	for sensorID := range reading.Sensors {
		trimmedSensorID = strings.TrimSpace(sensorID)
		if trimmedSensorID == "" {
			return ""
		}

		return trimmedSensorID
	}

	return ""
}

func (service *TelemetryService) IngestTelemetry(context context.Context, telemetry domaintelemetry.Reading) error {
	temperature := 0.0
	humidity := 0.0
	if sensorTemperature, hasTemperature := telemetry.Sensors["temperature"]; hasTemperature {
		temperature = sensorTemperature
	}
	if sensorTemperature, hasTemperature := telemetry.Sensors["dht11-temp"]; hasTemperature {
		temperature = sensorTemperature
	}
	if sensorHumidity, hasHumidity := telemetry.Sensors["humidity"]; hasHumidity {
		humidity = sensorHumidity
	}
	if sensorHumidity, hasHumidity := telemetry.Sensors["humidity_dht11"]; hasHumidity {
		humidity = sensorHumidity
	}
	if sensorHumidity, hasHumidity := telemetry.Sensors["dht11-humidity"]; hasHumidity {
		humidity = sensorHumidity
	}

	sensors := make(map[string]float64, len(telemetry.Sensors))
	for key, value := range telemetry.Sensors {
		sensors[key] = value
	}

	reading := models.TelemetryReading{
		DeviceID:    telemetry.DeviceID,
		SensorID:    telemetry.SensorID,
		Temperature: temperature,
		Humidity:    humidity,
		Sensors:     sensors,
		CreatedAt:   telemetry.CreatedAt,
	}

	if telemetry.Meta != nil {
		reading.Meta = &models.DeviceMeta{
			Firmware: telemetry.Meta.Firmware,
			IP:       telemetry.Meta.IP,
			RSSI:     telemetry.Meta.RSSI,
			Uptime:   telemetry.Meta.Uptime,
			GPS:      (*models.Position)(telemetry.Meta.GPS),
		}
	}

	if err := service.ProcessTelemetry(context, reading); err != nil {
		return err
	}

	metadataForDevice := reading.Meta
	if metadataForDevice == nil {
		if signalStrength, ok := reading.Sensors["signal_strength"]; ok {
			metadataForDevice = &models.DeviceMeta{RSSI: int(signalStrength)}
		}
	}

	if metadataForDevice != nil && service.metadataUpdater != nil {
		if err := service.metadataUpdater.UpdateMetadataFromTelemetry(context, reading.DeviceID, metadataForDevice); err != nil {
			if !errors.Is(err, repositories.ErrDeviceNotFound) {
				if service.logger != nil {
					service.logger.Warn("device metadata update failed", "deviceId", reading.DeviceID, "error", err)
				}
			} else if service.logger != nil {
				service.logger.Warn("device metadata update skipped: device not registered", "deviceId", reading.DeviceID)
			}
		}
	}

	if service.presenceUpdater != nil {
		if err := service.presenceUpdater.UpdatePresence(context, reading.DeviceID, reading.CreatedAt); err != nil {
			if !errors.Is(err, repositories.ErrDeviceNotFound) {
				if service.logger != nil {
					service.logger.Warn("device presence update failed", "deviceId", reading.DeviceID, "error", err)
				}
			} else if service.logger != nil {
				service.logger.Warn("device presence skipped: device not registered", "deviceId", reading.DeviceID)
			}
		}
	}

	if service.sensorDiscoveryUpdater != nil {
		sensorNames := make([]string, 0, len(reading.Sensors))
		for key := range reading.Sensors {
			sensorNames = append(sensorNames, key)
		}

		if err := service.sensorDiscoveryUpdater.UpdateDiscoveredSensors(context, reading.DeviceID, sensorNames); err != nil {
			if service.logger != nil {
				service.logger.Warn("device sensor discovery update failed", "deviceId", reading.DeviceID, "error", err)
			}
		}
	}

	if service.logger != nil {
		service.logger.Info("telemetry processed", "deviceId", reading.DeviceID, "createdAt", reading.CreatedAt)
	}

	return nil
}

func (service *TelemetryService) GetAllTelemetry(context context.Context) ([]models.TelemetryReading, error) {
	if service.repository == nil {
		return nil, errors.New("telemetry repository is not configured")
	}

	return service.repository.List(context)
}

func (service *TelemetryService) GetTelemetryByDeviceID(context context.Context, deviceID string) ([]models.TelemetryReading, error) {
	if service.repository == nil {
		return nil, errors.New("telemetry repository is not configured")
	}

	if strings.TrimSpace(deviceID) == "" {
		return nil, fmt.Errorf("%w: device id is required", ErrValidation)
	}

	return service.repository.ListByDeviceID(context, deviceID)
}

func (service *TelemetryService) GetTelemetryByDeviceIDAndSensorID(context context.Context, deviceID, sensorID string) ([]models.TelemetryReading, error) {
	if service.repository == nil {
		return nil, errors.New("telemetry repository is not configured")
	}

	if strings.TrimSpace(deviceID) == "" {
		return nil, fmt.Errorf("%w: device id is required", ErrValidation)
	}

	if strings.TrimSpace(sensorID) == "" {
		return nil, fmt.Errorf("%w: sensor id is required", ErrValidation)
	}

	return service.repository.ListByDeviceIDAndSensorID(context, deviceID, sensorID)
}

func (service *TelemetryService) GetTelemetryByDeviceIDWithDateFilter(context context.Context, deviceID string, period string, startDate, endDate *time.Time) ([]models.TelemetryReading, error) {
	if service.repository == nil {
		return nil, errors.New("telemetry repository is not configured")
	}

	if strings.TrimSpace(deviceID) == "" {
		return nil, fmt.Errorf("%w: device id is required", ErrValidation)
	}

	dateRange := calculateDateRange(period, startDate, endDate)
	return service.repository.ListByDeviceIDWithDateRange(context, deviceID, dateRange)
}

// GetTelemetryHistory returns the newest readings of a device, optionally narrowed by sensor, period and limit.
func (service *TelemetryService) GetTelemetryHistory(context context.Context, deviceID, sensorID, period string, startDate, endDate *time.Time, limit int) ([]models.TelemetryReading, error) {
	if service.repository == nil {
		return nil, errors.New("telemetry repository is not configured")
	}

	if strings.TrimSpace(deviceID) == "" {
		return nil, fmt.Errorf("%w: device id is required", ErrValidation)
	}

	return service.repository.ListHistory(context, deviceID, repositories.HistoryFilter{
		DateRange: calculateDateRange(period, startDate, endDate),
		SensorID:  sensorID,
		Limit:     limit,
	})
}

func (service *TelemetryService) ListTriggerExecutions(context context.Context, deviceID string, period string, startDate, endDate *time.Time) ([]models.IrrigationExecution, error) {
	if service.triggerRepository == nil {
		return nil, errors.New("trigger repository is not configured")
	}

	if strings.TrimSpace(deviceID) == "" {
		return nil, fmt.Errorf("%w: device id is required", ErrValidation)
	}

	return service.triggerRepository.ListExecutionsByDeviceID(context, deviceID, calculateDateRange(period, startDate, endDate))
}

func calculateDateRange(period string, startDate, endDate *time.Time) repositories.DateRange {
	now := time.Now().UTC()

	switch period {
	case "hour":
		start := time.Date(now.Year(), now.Month(), now.Day(), now.Hour(), 0, 0, 0, time.UTC)
		end := start.Add(1 * time.Hour)
		return repositories.DateRange{StartDate: &start, EndDate: &end}

	case "day":
		start := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
		end := start.Add(24 * time.Hour)
		return repositories.DateRange{StartDate: &start, EndDate: &end}

	case "week":
		// Start of week (Monday)
		weekday := int(now.Weekday())
		if weekday == 0 {
			weekday = 7
		}
		start := time.Date(now.Year(), now.Month(), now.Day()-weekday+1, 0, 0, 0, 0, time.UTC)
		end := start.Add(7 * 24 * time.Hour)
		return repositories.DateRange{StartDate: &start, EndDate: &end}

	case "month":
		start := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, time.UTC)
		end := start.AddDate(0, 1, 0)
		return repositories.DateRange{StartDate: &start, EndDate: &end}

	case "year":
		start := time.Date(now.Year(), 1, 1, 0, 0, 0, 0, time.UTC)
		end := start.AddDate(1, 0, 0)
		return repositories.DateRange{StartDate: &start, EndDate: &end}

	case "custom", "":
		return repositories.DateRange{StartDate: startDate, EndDate: endDate}

	default:
		// No filter
		return repositories.DateRange{}
	}
}

func (service *TelemetryService) GetLatestTelemetryByDeviceID(context context.Context, deviceID string) (models.TelemetryReading, error) {
	if service.repository == nil {
		return models.TelemetryReading{}, errors.New("telemetry repository is not configured")
	}

	if strings.TrimSpace(deviceID) == "" {
		return models.TelemetryReading{}, fmt.Errorf("%w: device id is required", ErrValidation)
	}

	return service.repository.GetLatestByDeviceID(context, deviceID)
}

// GetOverview returns the current state of every device in scope.
func (service *TelemetryService) GetOverview(context context.Context) ([]repositories.DeviceOverview, error) {
	if service.repository == nil {
		return nil, errors.New("telemetry repository is not configured")
	}
	return service.repository.ListOverview(context)
}

func validateTelemetryReading(reading models.TelemetryReading) error {
	return toDomainReading(reading).Validate()
}

func toDomainReading(reading models.TelemetryReading) domaintelemetry.Reading {
	domainReading := domaintelemetry.Reading{
		DeviceID:  reading.DeviceID,
		SensorID:  reading.SensorID,
		Sensors:   reading.Sensors,
		CreatedAt: reading.CreatedAt,
	}
	if reading.Meta != nil {
		domainReading.Meta = &domaintelemetry.DeviceMetadata{
			Firmware: reading.Meta.Firmware,
			IP:       reading.Meta.IP,
			RSSI:     reading.Meta.RSSI,
			Uptime:   reading.Meta.Uptime,
			GPS:      (*domaintelemetry.Position)(reading.Meta.GPS),
		}
	}

	return domainReading
}

// combineRecentValues remembers the reading and returns it together with the last values of the
// device's other sensors that were measured at about the same time. A delayed reading is evaluated with
// its own values, but does not replace newer remembered ones.
func (service *TelemetryService) combineRecentValues(reading models.TelemetryReading) map[string]float64 {
	service.recentValuesMutex.Lock()
	defer service.recentValuesMutex.Unlock()

	values := service.recentValues[reading.DeviceID]
	if values == nil {
		values = make(map[string]sensorValue, len(reading.Sensors))
		service.recentValues[reading.DeviceID] = values
	}
	// Devices set the time themselves. A value from the future must not block the correct ones after it.
	latestPlausible := time.Now().Add(recentValueWindow)
	for sensorID, value := range reading.Sensors {
		known, exists := values[sensorID]
		if !exists || !known.at.After(reading.CreatedAt) || known.at.After(latestPlausible) {
			values[sensorID] = sensorValue{value: value, at: reading.CreatedAt}
		}
	}

	inputs := make(map[string]float64, len(values))
	for sensorID, item := range values {
		if reading.CreatedAt.Sub(item.at).Abs() <= recentValueWindow {
			inputs[sensorID] = item.value
		}
	}
	for sensorID, value := range reading.Sensors {
		inputs[sensorID] = value
	}
	return inputs
}

func (service *TelemetryService) evaluateSensorTriggers(context context.Context, reading models.TelemetryReading) {
	recentValues := service.combineRecentValues(reading)

	service.triggerMutex.RLock()
	deviceTriggers, exists := service.triggers[reading.DeviceID]
	if !exists && service.triggerRepository != nil {
		service.triggerMutex.RUnlock()
		if err := service.loadDeviceTriggers(context, reading.DeviceID); err != nil {
			if service.logger != nil && !errors.Is(err, repositories.ErrNotFound) {
				service.logger.Error("load device triggers failed", "deviceId", reading.DeviceID, "error", err)
			}
			return
		}
		service.triggerMutex.RLock()
		deviceTriggers = service.triggers[reading.DeviceID]
		exists = deviceTriggers != nil
	}

	if !exists {
		service.triggerMutex.RUnlock()
		return
	}

	stateBySensor := service.triggerState[reading.DeviceID]
	triggersCopy := make(map[string]models.SensorTrigger, len(deviceTriggers))
	statesCopy := make(map[string]sensorTriggerState, len(deviceTriggers))
	for sensorID, trigger := range deviceTriggers {
		triggersCopy[sensorID] = trigger
		statesCopy[sensorID] = stateBySensor[sensorID]
	}
	service.triggerMutex.RUnlock()

	for sensorID, trigger := range triggersCopy {
		value, hasSensor := reading.Sensors[sensorID]
		if !hasSensor {
			continue
		}

		state := statesCopy[sensorID]

		if trigger.Min != nil {
			if value <= *trigger.Min {
				if !state.MinActive {
					targetDeviceID := resolveTargetDeviceID(reading.DeviceID, trigger)
					service.sendActivation(context, reading.DeviceID, targetDeviceID, sensorID, "below_min", "min", value, *trigger.Min)
					state.MinActive = true
				}
			} else {
				state.MinActive = false
			}
		}

		if trigger.Max != nil {
			if value >= *trigger.Max {
				if !state.MaxActive {
					targetDeviceID := resolveTargetDeviceID(reading.DeviceID, trigger)
					service.sendActivation(context, reading.DeviceID, targetDeviceID, sensorID, "above_max", "max", value, *trigger.Max)
					state.MaxActive = true
				}
			} else {
				state.MaxActive = false
			}
		}

		// Fuzzy trigger evaluation (if fuzzy config present)
		if len(trigger.FuzzyConfig) > 0 {
			var fTrigger fuzzy.FuzzyTrigger
			if err := json.Unmarshal(trigger.FuzzyConfig, &fTrigger); err != nil {
				if service.logger != nil {
					service.logger.Warn("invalid fuzzy trigger config, skipping", "deviceId", reading.DeviceID, "sensorId", sensorID, "error", err)
				}
			} else {
				inputs := make(map[string]float64, len(recentValues))
				for k, v := range recentValues {
					inputs[k] = v
				}

				fTrigger.FillSensor(sensorID)

				eval, err := fuzzy.EvaluateTrigger(fTrigger, inputs)
				if err != nil {
					if service.logger != nil {
						service.logger.Warn("fuzzy evaluation failed", "deviceId", reading.DeviceID, "sensorId", sensorID, "error", err)
					}
				} else {
					// Log membership degrees (sparse)
					if service.logger != nil {
						service.logger.Debug("fuzzy evaluation", "deviceId", reading.DeviceID, "sensorId", sensorID, "memberships", eval.Memberships, "rules", eval.Rules)
					}

					// For each rule result with strength > 0, send activation command
					for _, rr := range eval.Rules {
						if rr.Strength <= 0 {
							continue
						}

						targetDeviceID := resolveTargetDeviceID(reading.DeviceID, trigger)

						if rr.Action.Type == "http" {
							service.sendFuzzyHTTPAction(context, reading.DeviceID, targetDeviceID, sensorID, rr, inputs, eval.Memberships)
							continue
						}

						// Use trigger name including rule for clarity
						cmd := domaintrigger.ActivationCommand{
							DeviceID:  targetDeviceID,
							Trigger:   "fuzzy:" + rr.Name,
							Sensor:    sensorID,
							LimitType: rr.Action.Type,
							Value:     rr.Value,
							Threshold: rr.Strength,
							Activated: true,
							Timestamp: time.Now().UTC().Unix(),
						}

						reason := fmt.Sprintf("source_device=%s sensor=%s action=%s value=%.4f strength=%.4f", reading.DeviceID, sensorID, rr.Action.Type, rr.Value, rr.Strength)
						service.publishActivationCommand(context, cmd, reason)
					}
				}
			}
		}

		statesCopy[sensorID] = state
	}
	service.triggerMutex.Lock()
	if service.triggerState[reading.DeviceID] == nil {
		service.triggerState[reading.DeviceID] = make(map[string]sensorTriggerState)
	}
	for sensorID, state := range statesCopy {
		service.triggerState[reading.DeviceID][sensorID] = state
	}
	service.triggerMutex.Unlock()
}

func (service *TelemetryService) sendFuzzyHTTPAction(context context.Context, sourceDeviceID, targetDeviceID, sensorID string, ruleResult fuzzy.RuleResult, inputs map[string]float64, memberships map[string]map[string]float64) {
	actionURL := strings.TrimSpace(ruleResult.Action.URL)
	if actionURL == "" {
		if service.logger != nil {
			service.logger.Warn("http action skipped: empty url", "sourceDeviceId", sourceDeviceID, "sensorId", sensorID, "rule", ruleResult.Name)
		}
		return
	}

	method := strings.ToUpper(strings.TrimSpace(ruleResult.Action.Method))
	if method == "" {
		method = http.MethodPost
	}

	payload := map[string]any{
		"sourceDeviceId": sourceDeviceID,
		"targetDeviceId": targetDeviceID,
		"sensorId":       sensorID,
		"rule":           ruleResult.Name,
		"strength":       ruleResult.Strength,
		"value":          ruleResult.Value,
		"action":         ruleResult.Action,
		"inputs":         inputs,
		"memberships":    memberships,
		"timestamp":      time.Now().UTC().Unix(),
	}

	body := strings.TrimSpace(ruleResult.Action.Body)
	if body == "" {
		buf, err := json.Marshal(payload)
		if err != nil {
			if service.logger != nil {
				service.logger.Error("http action payload marshal failed", "url", actionURL, "rule", ruleResult.Name, "error", err)
			}
			return
		}
		body = string(buf)
	}

	req, err := http.NewRequestWithContext(context, method, actionURL, bytes.NewBufferString(body))
	if err != nil {
		if service.logger != nil {
			service.logger.Error("http action request build failed", "url", actionURL, "rule", ruleResult.Name, "error", err)
		}
		return
	}

	hasContentType := false
	for key, value := range ruleResult.Action.Headers {
		req.Header.Set(key, value)
		if strings.EqualFold(key, "content-type") {
			hasContentType = true
		}
	}
	if !hasContentType {
		req.Header.Set("Content-Type", "application/json")
	}

	client := service.httpClient
	if client == nil {
		client = &http.Client{Timeout: 5 * time.Second}
	}

	response, err := client.Do(req)
	if err != nil {
		if service.logger != nil {
			service.logger.Error("http action request failed", "url", actionURL, "method", method, "rule", ruleResult.Name, "error", err)
		}
		return
	}
	defer response.Body.Close()

	if response.StatusCode < 200 || response.StatusCode >= 300 {
		if service.logger != nil {
			service.logger.Warn("http action returned non-success status", "url", actionURL, "method", method, "rule", ruleResult.Name, "status", response.StatusCode)
		}
		return
	}

	if service.logger != nil {
		service.logger.Info("http action sent", "url", actionURL, "method", method, "rule", ruleResult.Name, "status", response.StatusCode)
	}
}

func (service *TelemetryService) sendActivation(context context.Context, sourceDeviceID, deviceID, sensorID, triggerType, limitType string, value, threshold float64) {

	command := domaintrigger.ActivationCommand{
		DeviceID:  deviceID,
		Trigger:   triggerType,
		Sensor:    sensorID,
		LimitType: limitType,
		Value:     value,
		Threshold: threshold,
		Activated: true,
		Timestamp: time.Now().UTC().Unix(),
	}

	reason := fmt.Sprintf("source_device=%s sensor=%s limit=%s value=%.4f threshold=%.4f", sourceDeviceID, sensorID, limitType, value, threshold)
	service.publishActivationCommand(context, command, reason)
}

func (service *TelemetryService) publishActivationCommand(context context.Context, command domaintrigger.ActivationCommand, reason string) {
	if service.triggerPublisher == nil {
		if service.logger != nil {
			service.logger.Warn("activation not sent: trigger publisher not configured", "deviceId", command.DeviceID, "triggerType", command.Trigger)
		}
		service.persistExecutionAttempt(context, command, reason, models.IrrigationExecutionStatusFailed, errors.New("trigger publisher not configured"))
		return
	}

	err := service.triggerPublisher.PublishActivationCommand(context, command)

	var unconfirmed *outbound.UnconfirmedActivationError
	if errors.As(err, &unconfirmed) {
		if service.logger != nil {
			service.logger.Warn("activation outcome unknown", "deviceId", command.DeviceID, "triggerType", command.Trigger, "error", err)
		}
		executionID, saved := service.persistExecutionAttempt(context, command, reason, models.IrrigationExecutionStatusUnknown, err)
		if saved && unconfirmed.AwaitConfirmation != nil {
			go service.reconcileExecution(context, executionID, command, unconfirmed.AwaitConfirmation)
		}
		return
	}

	if err != nil {
		if service.logger != nil {
			service.logger.Error("activation publish failed", "deviceId", command.DeviceID, "triggerType", command.Trigger, "error", err)
		}
		service.persistExecutionAttempt(context, command, reason, models.IrrigationExecutionStatusFailed, err)
		return
	}

	service.persistExecutionAttempt(context, command, reason, models.IrrigationExecutionStatusSucceeded, nil)

	if service.logger != nil {
		service.logger.Info("activation command published", "deviceId", command.DeviceID, "triggerType", command.Trigger, "value", command.Value, "threshold", command.Threshold)
	}
}

// reconcileExecution marks an execution as succeeded once a late acknowledgement arrives; otherwise it stays unknown.
func (service *TelemetryService) reconcileExecution(ctx context.Context, executionID uint64, command domaintrigger.ActivationCommand, awaitConfirmation func() error) {
	if err := awaitConfirmation(); err != nil {
		if service.logger != nil {
			service.logger.Warn("activation was never confirmed", "deviceId", command.DeviceID, "executionId", executionID, "error", err)
		}
		return
	}

	// The telemetry request that fired the trigger may be long gone.
	updateContext, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
	defer cancel()

	if err := service.triggerRepository.ConfirmExecution(updateContext, executionID); err != nil {
		if service.logger != nil {
			service.logger.Error("confirm trigger execution failed", "deviceId", command.DeviceID, "executionId", executionID, "error", err)
		}
		return
	}

	if service.logger != nil {
		service.logger.Info("activation confirmed late", "deviceId", command.DeviceID, "executionId", executionID)
	}
}

// persistExecutionAttempt reports whether the attempt was stored, and under which ID.
func (service *TelemetryService) persistExecutionAttempt(context context.Context, command domaintrigger.ActivationCommand, reason, status string, attemptError error) (uint64, bool) {
	if service.triggerRepository == nil {
		return 0, false
	}

	triggeredAt := time.Now().UTC()
	if command.Timestamp > 0 {
		triggeredAt = time.Unix(command.Timestamp, 0).UTC()
	}

	execution := models.IrrigationExecution{
		RuleID:      command.Trigger,
		DeviceID:    command.DeviceID,
		TriggeredAt: triggeredAt,
		Reason:      reason,
		Status:      status,
	}

	if attemptError != nil {
		errorMessage := attemptError.Error()
		execution.ErrorMessage = &errorMessage
	}

	executionID, err := service.triggerRepository.SaveExecution(context, execution)
	if err != nil {
		if service.logger != nil {
			service.logger.Warn("persist trigger execution failed", "deviceId", command.DeviceID, "ruleId", command.Trigger, "error", err)
		}
		return 0, false
	}

	if service.logger != nil {
		if execution.ErrorMessage != nil {
			service.logger.Info("trigger execution persisted", "deviceId", execution.DeviceID, "ruleId", execution.RuleID, "status", execution.Status, "reason", execution.Reason, "error", *execution.ErrorMessage)
			return executionID, true
		}

		service.logger.Info("trigger execution persisted", "deviceId", execution.DeviceID, "ruleId", execution.RuleID, "status", execution.Status, "reason", execution.Reason)
	}

	return executionID, true
}

// ensureTriggersLoaded must run before a trigger is changed. Otherwise the cache would hold only
// that trigger, and the other triggers of the device would neither be listed nor evaluated.
func (service *TelemetryService) ensureTriggersLoaded(ctx context.Context, deviceID string) error {
	service.triggerMutex.RLock()
	_, loaded := service.triggers[deviceID]
	service.triggerMutex.RUnlock()
	if loaded {
		return nil
	}

	if err := service.loadDeviceTriggers(ctx, deviceID); err != nil && !errors.Is(err, repositories.ErrNotFound) {
		return err
	}
	return nil
}

func (service *TelemetryService) loadDeviceTriggers(context context.Context, deviceID string) error {
	if service.triggerRepository == nil {
		return repositories.ErrNotFound
	}

	triggers, err := service.triggerRepository.ListByDeviceID(context, deviceID)
	if err != nil {
		return err
	}

	service.triggerMutex.Lock()
	defer service.triggerMutex.Unlock()

	// Loaded by another request in the meantime, and possibly changed since this list was read.
	if service.triggers[deviceID] != nil {
		return nil
	}

	if len(triggers) == 0 {
		service.triggers[deviceID] = map[string]models.SensorTrigger{}
		if service.triggerState[deviceID] == nil {
			service.triggerState[deviceID] = map[string]sensorTriggerState{}
		}
		return nil
	}

	service.triggers[deviceID] = triggers
	for sensorID, trigger := range service.triggers[deviceID] {
		service.triggers[deviceID][sensorID] = normalizeTriggerTarget(deviceID, trigger)
	}
	if service.triggerState[deviceID] == nil {
		service.triggerState[deviceID] = make(map[string]sensorTriggerState, len(triggers))
	}
	for sensorID := range triggers {
		if _, exists := service.triggerState[deviceID][sensorID]; !exists {
			service.triggerState[deviceID][sensorID] = sensorTriggerState{}
		}
	}

	return nil
}

func resolveTargetDeviceID(sourceDeviceID string, trigger models.SensorTrigger) string {
	trimmedTarget := strings.TrimSpace(trigger.TargetDeviceID)
	if trimmedTarget != "" {
		return trimmedTarget
	}

	return sourceDeviceID
}

func normalizeTriggerTarget(deviceID string, trigger models.SensorTrigger) models.SensorTrigger {
	if strings.TrimSpace(trigger.TargetDeviceID) == "" {
		trigger.TargetDeviceID = deviceID
		return trigger
	}

	trigger.TargetDeviceID = strings.TrimSpace(trigger.TargetDeviceID)
	return trigger
}
