package services

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"agronode/backend/internal/application/ports/outbound"
	telemetryusecase "agronode/backend/internal/application/usecases/telemetry"
	domaintelemetry "agronode/backend/internal/domain/telemetry"
	domaintrigger "agronode/backend/internal/domain/trigger"
	"agronode/backend/internal/fuzzy"
	"agronode/backend/internal/models"
	"agronode/backend/internal/repositories"
)

type telemetryRepositoryStub struct {
	historyFilter repositories.HistoryFilter
	saved         []models.TelemetryReading
	saveError     error
}

type domainTelemetryRepositoryStub struct {
	saved []domaintelemetry.Reading
}

func (stub *domainTelemetryRepositoryStub) SaveTelemetry(_ context.Context, reading domaintelemetry.Reading) error {
	stub.saved = append(stub.saved, reading)
	return nil
}

type devicePresenceUpdaterStub struct {
	updatedDeviceID string
	updatedSeenAt   time.Time
	err             error
}

type deviceMetadataUpdaterStub struct {
	updatedDeviceID string
	updatedMeta     *models.DeviceMeta
	err             error
}

type sensorRepositoryStub struct {
	upserts []struct {
		deviceID string
		sensorID string
	}
	listResult  []models.Sensor
	listError   error
	upsertError error
}

func (stub *devicePresenceUpdaterStub) UpdatePresence(_ context.Context, deviceID string, seenAt time.Time) error {
	stub.updatedDeviceID = deviceID
	stub.updatedSeenAt = seenAt
	return stub.err
}

func (stub *deviceMetadataUpdaterStub) UpdateMetadataFromTelemetry(_ context.Context, deviceID string, meta *models.DeviceMeta) error {
	stub.updatedDeviceID = deviceID
	stub.updatedMeta = meta
	return stub.err
}

func (stub *sensorRepositoryStub) Upsert(_ context.Context, deviceID, sensorID string) error {
	if stub.upsertError != nil {
		return stub.upsertError
	}

	stub.upserts = append(stub.upserts, struct {
		deviceID string
		sensorID string
	}{deviceID: deviceID, sensorID: sensorID})
	return nil
}

func (stub *sensorRepositoryStub) ListByDeviceID(_ context.Context, _ string) ([]models.Sensor, error) {
	return stub.listResult, stub.listError
}

type triggerPublisherStub struct {
	commands []domaintrigger.ActivationCommand
	err      error
}

type triggerRepositoryStub struct {
	executions       []models.IrrigationExecution
	saveExecutionErr error
	confirmed        chan uint64
}

func (stub *triggerRepositoryStub) Upsert(context.Context, string, string, models.SensorTrigger) error {
	return nil
}

func (stub *triggerRepositoryStub) GetByDeviceAndSensor(context.Context, string, string) (models.SensorTrigger, error) {
	return models.SensorTrigger{}, repositories.ErrNotFound
}

func (stub *triggerRepositoryStub) ListByDeviceID(context.Context, string) (map[string]models.SensorTrigger, error) {
	return map[string]models.SensorTrigger{}, nil
}

func (stub *triggerRepositoryStub) DeleteByDeviceAndSensor(context.Context, string, string) error {
	return nil
}

func (stub *triggerRepositoryStub) SaveExecution(_ context.Context, execution models.IrrigationExecution) (uint64, error) {
	if stub.saveExecutionErr != nil {
		return 0, stub.saveExecutionErr
	}

	stub.executions = append(stub.executions, execution)
	return uint64(len(stub.executions)), nil
}

func (stub *triggerRepositoryStub) ConfirmExecution(ctx context.Context, executionID uint64) error {
	if ctx.Err() != nil {
		return ctx.Err()
	}
	stub.confirmed <- executionID
	return nil
}

func (stub *triggerRepositoryStub) ListExecutionsByDeviceID(context.Context, string, repositories.DateRange) ([]models.IrrigationExecution, error) {
	return stub.executions, nil
}

func (publisher *triggerPublisherStub) PublishActivationCommand(_ context.Context, command domaintrigger.ActivationCommand) error {
	if publisher.err != nil {
		return publisher.err
	}

	publisher.commands = append(publisher.commands, command)
	return nil
}

func (repository *telemetryRepositoryStub) Save(_ context.Context, reading models.TelemetryReading) error {
	if repository.saveError != nil {
		return repository.saveError
	}
	repository.saved = append(repository.saved, reading)
	return nil
}

func (repository *telemetryRepositoryStub) List(context.Context) ([]models.TelemetryReading, error) {
	return nil, nil
}

func (repository *telemetryRepositoryStub) ListByDeviceID(context.Context, string) ([]models.TelemetryReading, error) {
	return nil, nil
}

func (repository *telemetryRepositoryStub) ListByDeviceIDAndSensorID(context.Context, string, string) ([]models.TelemetryReading, error) {
	return nil, nil
}

func (repository *telemetryRepositoryStub) ListByDeviceIDWithDateRange(_ context.Context, _ string, _ repositories.DateRange) ([]models.TelemetryReading, error) {
	return nil, nil
}

func (repository *telemetryRepositoryStub) ListHistory(_ context.Context, _ string, filter repositories.HistoryFilter) ([]models.TelemetryReading, error) {
	repository.historyFilter = filter
	return nil, nil
}

func TestTelemetryService_HistoryHonoursDatesWithoutPeriod(t *testing.T) {
	repository := &telemetryRepositoryStub{}
	start := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	end := start.Add(24 * time.Hour)

	if _, err := NewTelemetryService(repository, nil).GetTelemetryHistory(context.Background(), "esp32-lab", "humidity", "", &start, &end, 5); err != nil {
		t.Fatal(err)
	}

	filter := repository.historyFilter
	if filter.StartDate != &start || filter.EndDate != &end || filter.SensorID != "humidity" || filter.Limit != 5 {
		t.Fatalf("unexpected filter %#v", filter)
	}
}

func (repository *telemetryRepositoryStub) ListOverview(context.Context) ([]repositories.DeviceOverview, error) {
	return nil, nil
}

func (repository *telemetryRepositoryStub) GetLatestByDeviceID(context.Context, string) (models.TelemetryReading, error) {
	return models.TelemetryReading{}, nil
}

func TestTelemetryService_ProcessTelemetry(t *testing.T) {
	t.Run("saves valid telemetry", func(t *testing.T) {
		repository := &telemetryRepositoryStub{}
		service := NewTelemetryService(repository, nil)

		now := time.Now().UTC().Truncate(time.Second)
		reading := models.TelemetryReading{
			DeviceID:    "esp32-lab",
			SensorID:    "dht11",
			Temperature: 24.5,
			Humidity:    60,
			Sensors: map[string]float64{
				"temperature": 24.5,
				"humidity":    60,
			},
			CreatedAt: now,
		}

		err := service.ProcessTelemetry(context.Background(), reading)
		if err != nil {
			t.Fatalf("expected no error, got %v", err)
		}

		if len(repository.saved) != 1 {
			t.Fatalf("expected 1 saved reading, got %d", len(repository.saved))
		}

		saved := repository.saved[0]
		if saved.DeviceID != reading.DeviceID {
			t.Fatalf("expected deviceID %q, got %q", reading.DeviceID, saved.DeviceID)
		}
	})

	t.Run("rejects invalid telemetry", func(t *testing.T) {
		repository := &telemetryRepositoryStub{}
		service := NewTelemetryService(repository, nil)

		err := service.ProcessTelemetry(context.Background(), models.TelemetryReading{
			DeviceID:    "   ",
			Temperature: 24.5,
			Humidity:    60,
			Sensors: map[string]float64{
				"temperature": 24.5,
			},
			CreatedAt: time.Now().UTC(),
		})

		if !errors.Is(err, ErrValidation) {
			t.Fatalf("expected ErrValidation, got %v", err)
		}

		if len(repository.saved) != 0 {
			t.Fatalf("expected no saved readings, got %d", len(repository.saved))
		}
	})

	t.Run("upserts sensor for explicit sensor id", func(t *testing.T) {
		repository := &telemetryRepositoryStub{}
		sensorRepository := &sensorRepositoryStub{}
		service := NewTelemetryService(repository, nil)
		service.SetSensorRepository(sensorRepository)

		err := service.ProcessTelemetry(context.Background(), models.TelemetryReading{
			DeviceID:    "esp32-lab",
			SensorID:    "dht11",
			Temperature: 24.5,
			Humidity:    60,
			Sensors: map[string]float64{
				"temperature": 24.5,
				"humidity":    60,
			},
			CreatedAt: time.Now().UTC(),
		})
		if err != nil {
			t.Fatalf("expected no error, got %v", err)
		}

		if len(sensorRepository.upserts) != 1 {
			t.Fatalf("expected 1 sensor upsert, got %d", len(sensorRepository.upserts))
		}

		if sensorRepository.upserts[0].sensorID != "dht11" {
			t.Fatalf("expected upsert sensor id %q, got %q", "dht11", sensorRepository.upserts[0].sensorID)
		}
	})

	t.Run("upserts single discovered sensor when sensor id is missing", func(t *testing.T) {
		repository := &telemetryRepositoryStub{}
		sensorRepository := &sensorRepositoryStub{}
		service := NewTelemetryService(repository, nil)
		service.SetSensorRepository(sensorRepository)

		err := service.ProcessTelemetry(context.Background(), models.TelemetryReading{
			DeviceID: "esp32-lab",
			Sensors: map[string]float64{
				"co2": 420,
			},
			CreatedAt: time.Now().UTC(),
		})
		if err != nil {
			t.Fatalf("expected no error, got %v", err)
		}

		if len(sensorRepository.upserts) != 1 {
			t.Fatalf("expected 1 sensor upsert, got %d", len(sensorRepository.upserts))
		}

		if sensorRepository.upserts[0].sensorID != "co2" {
			t.Fatalf("expected upsert sensor id %q, got %q", "co2", sensorRepository.upserts[0].sensorID)
		}
	})

	t.Run("returns error when sensor upsert fails", func(t *testing.T) {
		repository := &telemetryRepositoryStub{}
		sensorRepository := &sensorRepositoryStub{upsertError: errors.New("upsert failed")}
		service := NewTelemetryService(repository, nil)
		service.SetSensorRepository(sensorRepository)

		err := service.ProcessTelemetry(context.Background(), models.TelemetryReading{
			DeviceID: "esp32-lab",
			SensorID: "dht11",
			Sensors: map[string]float64{
				"temperature": 24.5,
			},
			CreatedAt: time.Now().UTC(),
		})
		if err == nil {
			t.Fatal("expected error, got nil")
		}

		if len(repository.saved) != 0 {
			t.Fatalf("expected no telemetry save on sensor upsert failure, got %d", len(repository.saved))
		}
	})
}

func TestTelemetryService_ProcessTelemetryUsesIngestUseCase(t *testing.T) {
	legacyRepository := &telemetryRepositoryStub{}
	domainRepository := &domainTelemetryRepositoryStub{}
	ingestor := telemetryusecase.NewIngest(domainRepository, nil)
	service := NewTelemetryServiceWithIngest(legacyRepository, ingestor, nil)

	err := service.ProcessTelemetry(context.Background(), models.TelemetryReading{
		DeviceID:  "esp32-lab",
		SensorID:  "temperature",
		Sensors:   map[string]float64{"temperature": 24.5},
		CreatedAt: time.Now().UTC(),
	})
	if err != nil {
		t.Fatalf("ProcessTelemetry returned error: %v", err)
	}
	if len(domainRepository.saved) != 1 {
		t.Fatalf("expected application repository to save one reading, got %d", len(domainRepository.saved))
	}
	if len(legacyRepository.saved) != 0 {
		t.Fatalf("expected legacy repository not to save telemetry, got %d", len(legacyRepository.saved))
	}
}

func TestTelemetryService_GetTelemetryByDeviceIDAndSensorID(t *testing.T) {
	repository := &telemetryRepositoryStub{}
	service := NewTelemetryService(repository, nil)

	_, err := service.GetTelemetryByDeviceIDAndSensorID(context.Background(), "esp32-lab", "temperature")
	if err != nil {
		t.Fatalf("expected no error, got %v", err)
	}
}

func TestTelemetryService_HandleTelemetry_Presence(t *testing.T) {
	t.Run("updates device presence after telemetry processing", func(t *testing.T) {
		repository := &telemetryRepositoryStub{}
		presenceUpdater := &devicePresenceUpdaterStub{}
		service := NewTelemetryService(repository, nil)
		service.SetPresenceUpdater(presenceUpdater)

		envelope := domaintelemetry.Reading{
			DeviceID:  "esp32-lab",
			SensorID:  "dht11",
			CreatedAt: time.Date(2026, 6, 1, 12, 0, 0, 0, time.UTC),
			Sensors: map[string]float64{
				"temperature": 24.5,
				"humidity":    61,
			},
		}

		err := service.IngestTelemetry(context.Background(), envelope)
		if err != nil {
			t.Fatalf("expected no error, got %v", err)
		}

		if presenceUpdater.updatedDeviceID != "esp32-lab" {
			t.Fatalf("expected updated device id %q, got %q", "esp32-lab", presenceUpdater.updatedDeviceID)
		}

		if presenceUpdater.updatedSeenAt.IsZero() {
			t.Fatal("expected non-zero presence updated timestamp")
		}
	})

	t.Run("does not fail telemetry processing when device not found", func(t *testing.T) {
		repository := &telemetryRepositoryStub{}
		presenceUpdater := &devicePresenceUpdaterStub{err: repositories.ErrDeviceNotFound}
		service := NewTelemetryService(repository, nil)
		service.SetPresenceUpdater(presenceUpdater)

		envelope := domaintelemetry.Reading{
			DeviceID:  "esp32-lab",
			SensorID:  "temperature",
			CreatedAt: time.Now().UTC(),
			Sensors: map[string]float64{
				"temperature": 23,
			},
		}

		err := service.IngestTelemetry(context.Background(), envelope)
		if err != nil {
			t.Fatalf("expected no error, got %v", err)
		}
	})

	t.Run("updates device metadata when meta payload exists", func(t *testing.T) {
		repository := &telemetryRepositoryStub{}
		metadataUpdater := &deviceMetadataUpdaterStub{}
		service := NewTelemetryService(repository, nil)
		service.SetMetadataUpdater(metadataUpdater)

		envelope := domaintelemetry.Reading{
			DeviceID:  "esp32-lab",
			SensorID:  "temperature",
			CreatedAt: time.Now().UTC(),
			Meta: &domaintelemetry.DeviceMetadata{
				Firmware: "1.0.1",
				IP:       "192.168.1.50",
				RSSI:     -65,
				Uptime:   123,
			},
			Sensors: map[string]float64{
				"temperature": 23,
			},
		}

		err := service.IngestTelemetry(context.Background(), envelope)
		if err != nil {
			t.Fatalf("expected no error, got %v", err)
		}

		if metadataUpdater.updatedDeviceID != "esp32-lab" {
			t.Fatalf("expected updated device id %q, got %q", "esp32-lab", metadataUpdater.updatedDeviceID)
		}

		if metadataUpdater.updatedMeta == nil {
			t.Fatal("expected metadata updater to receive telemetry meta")
		}

		if metadataUpdater.updatedMeta.RSSI != -65 {
			t.Fatalf("expected rssi -65, got %d", metadataUpdater.updatedMeta.RSSI)
		}
	})

	t.Run("updates device metadata from signal_strength sensor when meta is missing", func(t *testing.T) {
		repository := &telemetryRepositoryStub{}
		metadataUpdater := &deviceMetadataUpdaterStub{}
		service := NewTelemetryService(repository, nil)
		service.SetMetadataUpdater(metadataUpdater)

		envelope := domaintelemetry.Reading{
			DeviceID:  "esp32-lab",
			SensorID:  "temperature",
			CreatedAt: time.Now().UTC(),
			Sensors: map[string]float64{
				"temperature":     23,
				"signal_strength": -71,
			},
		}

		err := service.IngestTelemetry(context.Background(), envelope)
		if err != nil {
			t.Fatalf("expected no error, got %v", err)
		}

		if metadataUpdater.updatedMeta == nil {
			t.Fatal("expected metadata updater to receive fallback meta")
		}

		if metadataUpdater.updatedMeta.RSSI != -71 {
			t.Fatalf("expected fallback rssi -71, got %d", metadataUpdater.updatedMeta.RSSI)
		}
	})
}

func TestTelemetryService_SetSensorTrigger(t *testing.T) {
	t.Run("rejects invalid min max combination", func(t *testing.T) {
		repository := &telemetryRepositoryStub{}
		service := NewTelemetryService(repository, nil)

		minValue := 30.0
		maxValue := 20.0
		err := service.SetSensorTrigger(context.Background(), "esp32-lab", "temperature", models.SensorTrigger{
			Min: &minValue,
			Max: &maxValue,
		})

		if !errors.Is(err, ErrValidation) {
			t.Fatalf("expected ErrValidation, got %v", err)
		}
	})

	t.Run("persists sensor entry when trigger is configured", func(t *testing.T) {
		repository := &telemetryRepositoryStub{}
		sensorRepository := &sensorRepositoryStub{}
		service := NewTelemetryService(repository, nil)
		service.SetSensorRepository(sensorRepository)

		maxValue := 50.0
		err := service.SetSensorTrigger(context.Background(), "esp32-lab", "temperature", models.SensorTrigger{Max: &maxValue})
		if err != nil {
			t.Fatalf("expected no error, got %v", err)
		}

		if len(sensorRepository.upserts) != 1 {
			t.Fatalf("expected 1 sensor upsert, got %d", len(sensorRepository.upserts))
		}

		if sensorRepository.upserts[0].deviceID != "esp32-lab" || sensorRepository.upserts[0].sensorID != "temperature" {
			t.Fatalf("unexpected sensor upsert: %#v", sensorRepository.upserts[0])
		}
	})

	t.Run("stores and returns trigger", func(t *testing.T) {
		repository := &telemetryRepositoryStub{}
		service := NewTelemetryService(repository, nil)

		minValue := 10.0
		maxValue := 50.0
		err := service.SetSensorTrigger(context.Background(), "esp32-lab", "humidity", models.SensorTrigger{
			Min: &minValue,
			Max: &maxValue,
		})
		if err != nil {
			t.Fatalf("expected no error, got %v", err)
		}

		if len(repository.saved) != 0 {
			t.Fatalf("expected no telemetry rows to be saved when storing a trigger, got %d", len(repository.saved))
		}

		trigger, err := service.GetSensorTrigger(context.Background(), "esp32-lab", "humidity")
		if err != nil {
			t.Fatalf("expected no error, got %v", err)
		}

		if trigger.Min == nil || *trigger.Min != minValue {
			t.Fatalf("expected min %v, got %v", minValue, trigger.Min)
		}

		if trigger.Max == nil || *trigger.Max != maxValue {
			t.Fatalf("expected max %v, got %v", maxValue, trigger.Max)
		}

		if trigger.TargetDeviceID != "esp32-lab" {
			t.Fatalf("expected target device id %q, got %q", "esp32-lab", trigger.TargetDeviceID)
		}
	})

	t.Run("returns not found for missing sensor on existing device", func(t *testing.T) {
		repository := &telemetryRepositoryStub{}
		service := NewTelemetryService(repository, nil)

		maxValue := 70.0
		err := service.SetSensorTrigger(context.Background(), "esp32-lab", "humidity", models.SensorTrigger{
			Max: &maxValue,
		})
		if err != nil {
			t.Fatalf("expected no error, got %v", err)
		}

		_, err = service.GetSensorTrigger(context.Background(), "esp32-lab", "temperature")
		if !errors.Is(err, repositories.ErrNotFound) {
			t.Fatalf("expected ErrNotFound, got %v", err)
		}
	})
}

func TestTelemetryService_FuzzyRuleCombinesSeparateMessages(t *testing.T) {
	publisher := &triggerPublisherStub{}
	service := NewTelemetryService(&telemetryRepositoryStub{}, nil)
	service.SetTriggerPublisher(publisher)
	rules := json.RawMessage(`{"membershipFunctions":[
		{"name":"high","sensor":"co2","type":"right_shoulder","parameters":[1000,1400]},
		{"name":"warm","sensor":"temp","type":"right_shoulder","parameters":[20,30]}],
		"rules":[{"name":"r","operator":"AND","conditions":[{"sensor":"co2","membership":"high"},{"sensor":"temp","membership":"warm"}],"action":{"type":"activate","value":1}}]}`)
	if err := service.SetSensorTrigger(context.Background(), "esp", "co2", models.SensorTrigger{FuzzyConfig: rules}); err != nil {
		t.Fatal(err)
	}

	start := time.Now().UTC()
	for _, step := range []struct {
		name, device, sensor string
		value                float64
		after                time.Duration
		commands             int
	}{
		{"only one condition is known", "esp", "co2", 1400, 0, 0},
		{"another device does not count", "other", "temp", 30, time.Second, 0},
		{"the rule waits for its own sensor", "esp", "temp", 25, time.Second, 0},
		{"both conditions are met", "esp", "co2", 1400, 2 * time.Second, 1},
		{"the last value of the window", "esp", "co2", 1400, time.Second + recentValueWindow, 2},
		{"the other value is too old", "esp", "co2", 1400, 2*time.Second + recentValueWindow, 2},
		{"a new low value replaces the old one", "esp", "temp", 10, 3*time.Second + recentValueWindow, 2},
		{"the condition is no longer met", "esp", "co2", 1400, 4*time.Second + recentValueWindow, 2},
	} {
		err := service.ProcessTelemetry(context.Background(), models.TelemetryReading{
			DeviceID: step.device, SensorID: step.sensor, Sensors: map[string]float64{step.sensor: step.value}, CreatedAt: start.Add(step.after),
		})
		if err != nil {
			t.Fatalf("%s: %v", step.name, err)
		}
		if len(publisher.commands) != step.commands {
			t.Fatalf("%s: %d commands, want %d", step.name, len(publisher.commands), step.commands)
		}
	}
	if got := publisher.commands[0].Threshold; got != 0.5 {
		t.Fatalf("strength %v, want the lower degree 0.5", got)
	}
}

func TestTelemetryService_DelayedReadingKeepsNewerValues(t *testing.T) {
	publisher := &triggerPublisherStub{}
	service := NewTelemetryService(&telemetryRepositoryStub{}, nil)
	service.SetTriggerPublisher(publisher)
	rules := json.RawMessage(`{"membershipFunctions":[{"name":"warm","sensor":"temp","type":"right_shoulder","parameters":[20,30]}],
		"rules":[{"name":"r","conditions":[{"sensor":"temp","membership":"warm"}],"action":{"type":"activate","value":1}}]}`)
	for _, sensor := range []string{"co2", "temp"} {
		if err := service.SetSensorTrigger(context.Background(), "esp", sensor, models.SensorTrigger{FuzzyConfig: rules}); err != nil {
			t.Fatal(err)
		}
	}

	start := time.Now().UTC().Add(-time.Minute)
	for _, step := range []struct {
		name, sensor string
		value        float64
		after        time.Duration
		commands     int
	}{
		{"warm", "temp", 30, 2 * time.Second, 1},
		{"a delayed reading uses its own value", "temp", 10, time.Second, 1},
		{"the newer value is still known", "co2", 400, 3 * time.Second, 2},
		{"a clock far ahead", "temp", 30, 24 * time.Hour, 3},
		{"the clock is correct again", "temp", 30, 4 * time.Second, 4},
		{"the correct value is known", "co2", 400, 5 * time.Second, 5},
	} {
		err := service.ProcessTelemetry(context.Background(), models.TelemetryReading{
			DeviceID: "esp", SensorID: step.sensor, Sensors: map[string]float64{step.sensor: step.value}, CreatedAt: start.Add(step.after),
		})
		if err != nil {
			t.Fatalf("%s: %v", step.name, err)
		}
		if len(publisher.commands) != step.commands {
			t.Fatalf("%s: %d commands, want %d", step.name, len(publisher.commands), step.commands)
		}
	}
}

func TestTelemetryService_FuzzyUpdateKeepsActiveLimitAlarm(t *testing.T) {
	publisher := &triggerPublisherStub{}
	service := NewTelemetryService(&telemetryRepositoryStub{}, nil)
	service.SetTriggerPublisher(publisher)
	limit := 5.0
	send := func(want int) {
		t.Helper()
		err := service.ProcessTelemetry(context.Background(), models.TelemetryReading{
			DeviceID: "esp", SensorID: "co2", Sensors: map[string]float64{"co2": 50}, CreatedAt: time.Now().UTC(),
		})
		if err != nil || len(publisher.commands) != want {
			t.Fatalf("%d commands, want %d (%v)", len(publisher.commands), want, err)
		}
	}
	setLimit := func() {
		t.Helper()
		if err := service.SetSensorTrigger(context.Background(), "esp", "co2", models.SensorTrigger{Max: &limit}); err != nil {
			t.Fatal(err)
		}
	}

	setLimit()
	send(1)
	rules := json.RawMessage(`{"membershipFunctions":[{"name":"m","type":"triangle","parameters":[0,5,10]}],"rules":[]}`)
	if _, err := service.SetFuzzyConfig(context.Background(), "esp", "co2", rules, ""); err != nil {
		t.Fatal(err)
	}
	send(1)
	setLimit()
	send(2)
}

func TestTelemetryService_ConditionWithoutSensorUsesOwnSensor(t *testing.T) {
	publisher := &triggerPublisherStub{}
	service := NewTelemetryService(&telemetryRepositoryStub{}, nil)
	service.SetTriggerPublisher(publisher)
	rules := json.RawMessage(`{"membershipFunctions":[{"name":"high","type":"right_shoulder","parameters":[1000,1400]}],
		"rules":[{"name":"r","conditions":[{"membership":"high"}],"action":{"type":"activate","value":1}}]}`)
	if err := service.SetSensorTrigger(context.Background(), "esp", "co2", models.SensorTrigger{FuzzyConfig: rules}); err != nil {
		t.Fatal(err)
	}
	err := service.ProcessTelemetry(context.Background(), models.TelemetryReading{
		DeviceID: "esp", SensorID: "co2", Sensors: map[string]float64{"co2": 1400}, CreatedAt: time.Now().UTC(),
	})
	if err != nil || len(publisher.commands) != 1 {
		t.Fatalf("%d commands, want 1 (%v)", len(publisher.commands), err)
	}
}

type upsertRecorder struct {
	triggerRepositoryStub
	upserts []models.SensorTrigger
	onList  func()
}

func (recorder *upsertRecorder) Upsert(_ context.Context, _, _ string, trigger models.SensorTrigger) error {
	recorder.upserts = append(recorder.upserts, trigger)
	return nil
}

func (recorder *upsertRecorder) ListByDeviceID(context.Context, string) (map[string]models.SensorTrigger, error) {
	if recorder.onList != nil {
		recorder.onList()
	}
	return map[string]models.SensorTrigger{}, nil
}

func TestTelemetryService_LimitsUpdateDoesNotWriteFuzzyRules(t *testing.T) {
	repository := &upsertRecorder{}
	service := NewTelemetryService(nil, nil)
	service.SetTriggerRepository(repository)
	limit := 5.0
	rules := json.RawMessage(`{"membershipFunctions":[{"name":"m","type":"triangle","parameters":[0,5,10]}],"rules":[]}`)

	for _, trigger := range []models.SensorTrigger{{FuzzyConfig: rules}, {Max: &limit}} {
		if err := service.SetSensorTrigger(context.Background(), "esp32-lab", "co2", trigger); err != nil {
			t.Fatal(err)
		}
	}
	if len(repository.upserts) != 2 || len(repository.upserts[1].FuzzyConfig) != 0 {
		t.Fatalf("a limits update must leave the stored rules alone, got %+v", repository.upserts)
	}
	if active, err := service.GetSensorTrigger(context.Background(), "esp32-lab", "co2"); err != nil || string(active.FuzzyConfig) != string(rules) {
		t.Fatalf("active rules %s, error %v", active.FuzzyConfig, err)
	}
}

func TestTelemetryService_SlowLoadDoesNotUndoAChange(t *testing.T) {
	repository := &upsertRecorder{}
	service := NewTelemetryService(nil, nil)
	service.SetTriggerRepository(repository)
	limit := 5.0
	repository.onList = func() {
		// While the first list is being read, a trigger is saved.
		repository.onList = nil
		if err := service.SetSensorTrigger(context.Background(), "esp32-lab", "co2", models.SensorTrigger{Max: &limit}); err != nil {
			t.Error(err)
		}
	}
	if _, err := service.GetSensorTrigger(context.Background(), "esp32-lab", "co2"); err != nil {
		t.Fatalf("the saved trigger was replaced by the older list: %v", err)
	}
}

func TestTelemetryService_SetSensorTrigger_FuzzyValidation(t *testing.T) {
	repository := &telemetryRepositoryStub{}
	service := NewTelemetryService(repository, nil)

	// invalid fuzzy JSON
	invalidJSON := []byte(`{"membershipFunctions": [ { "name": "a" } ] }`)
	err := service.SetSensorTrigger(context.Background(), "esp32-lab", "temp", models.SensorTrigger{FuzzyConfig: invalidJSON})
	if !errors.Is(err, ErrValidation) {
		t.Fatalf("expected ErrValidation for invalid fuzzy json, got %v", err)
	}

	// valid fuzzy but semantic error (triangle wrong params)
	badTrig := fuzzy.FuzzyTrigger{MembershipFunctions: []fuzzy.MembershipFunction{{Name: "m", Sensor: "temp", Type: "triangle", Parameters: []float64{10, 5, 0}}}, Rules: []fuzzy.Rule{{Name: "r", Conditions: []fuzzy.Condition{{Sensor: "temp", Membership: "m"}}, Action: fuzzy.Action{Type: "x", Value: 1}}}}
	data, _ := json.Marshal(badTrig)
	err = service.SetSensorTrigger(context.Background(), "esp32-lab", "temp", models.SensorTrigger{FuzzyConfig: data})
	if !errors.Is(err, ErrValidation) {
		t.Fatalf("expected ErrValidation for semantic fuzzy error, got %v", err)
	}

	// valid fuzzy config should pass
	goodTrig := fuzzy.FuzzyTrigger{MembershipFunctions: []fuzzy.MembershipFunction{{Name: "m", Sensor: "temp", Type: "triangle", Parameters: []float64{0, 5, 10}}}, Rules: []fuzzy.Rule{{Name: "r", Conditions: []fuzzy.Condition{{Sensor: "temp", Membership: "m"}}, Action: fuzzy.Action{Type: "x", Value: 1}}}}
	data, _ = json.Marshal(goodTrig)
	err = service.SetSensorTrigger(context.Background(), "esp32-lab", "temp", models.SensorTrigger{FuzzyConfig: data})
	if err != nil {
		t.Fatalf("expected no error for valid fuzzy, got %v", err)
	}
}

func TestTelemetryService_GenericTriggerActivation_TargetDevice(t *testing.T) {
	repository := &telemetryRepositoryStub{}
	publisher := &triggerPublisherStub{}
	service := NewTelemetryService(repository, nil)
	service.SetTriggerPublisher(publisher)

	maxValue := 700.0
	err := service.SetSensorTrigger(context.Background(), "esp32-lab", "co2", models.SensorTrigger{
		Max:            &maxValue,
		TargetDeviceID: "pump-node-1",
	})
	if err != nil {
		t.Fatalf("expected no error, got %v", err)
	}

	now := time.Now().UTC()
	firstReading := models.TelemetryReading{
		DeviceID: "esp32-lab",
		SensorID: "co2",
		Sensors: map[string]float64{
			"co2": 800,
		},
		CreatedAt: now,
	}

	if err := service.ProcessTelemetry(context.Background(), firstReading); err != nil {
		t.Fatalf("expected no error, got %v", err)
	}

	if len(publisher.commands) != 1 {
		t.Fatalf("expected 1 activation command, got %d", len(publisher.commands))
	}

	if publisher.commands[0].DeviceID != "pump-node-1" {
		t.Fatalf("expected activation target device %q, got %q", "pump-node-1", publisher.commands[0].DeviceID)
	}
}

func TestTelemetryService_HandleTelemetry_Discovery(t *testing.T) {
	t.Run("forwards discovered sensor names", func(t *testing.T) {
		repository := &telemetryRepositoryStub{}
		presenceUpdater := &devicePresenceUpdaterStub{}
		discoveryUpdater := &deviceSensorDiscoveryUpdaterStub{}
		service := NewTelemetryService(repository, nil)
		service.SetPresenceUpdater(presenceUpdater)
		service.SetSensorDiscoveryUpdater(discoveryUpdater)

		envelope := domaintelemetry.Reading{
			DeviceID:  "esp32-lab",
			SensorID:  "temperature",
			CreatedAt: time.Now().UTC(),
			Sensors: map[string]float64{
				"temperature":   24.5,
				"humidity":      61,
				"co2":           410,
				"soil_moisture": 35,
			},
		}

		err := service.IngestTelemetry(context.Background(), envelope)
		if err != nil {
			t.Fatalf("expected no error, got %v", err)
		}

		if discoveryUpdater.updatedDeviceID != "esp32-lab" {
			t.Fatalf("expected updated device id %q, got %q", "esp32-lab", discoveryUpdater.updatedDeviceID)
		}

		if len(discoveryUpdater.updatedSensors) != 4 {
			t.Fatalf("expected 4 discovered sensors, got %v", discoveryUpdater.updatedSensors)
		}
	})
}

func TestTelemetryService_GenericTriggerActivation(t *testing.T) {
	repository := &telemetryRepositoryStub{}
	publisher := &triggerPublisherStub{}
	service := NewTelemetryService(repository, nil)
	service.SetTriggerPublisher(publisher)

	maxValue := 700.0
	err := service.SetSensorTrigger(context.Background(), "esp32-lab", "co2", models.SensorTrigger{Max: &maxValue})
	if err != nil {
		t.Fatalf("expected no error, got %v", err)
	}

	now := time.Now().UTC()
	firstReading := models.TelemetryReading{
		DeviceID: "esp32-lab",
		SensorID: "co2",
		Sensors: map[string]float64{
			"co2":         800,
			"temperature": 24,
		},
		CreatedAt: now,
	}

	if err := service.ProcessTelemetry(context.Background(), firstReading); err != nil {
		t.Fatalf("expected no error, got %v", err)
	}

	if len(publisher.commands) != 1 {
		t.Fatalf("expected 1 activation command, got %d", len(publisher.commands))
	}

	command := publisher.commands[0]
	if command.Sensor != "co2" || command.Trigger != "above_max" || command.LimitType != "max" {
		t.Fatalf("unexpected command: %+v", command)
	}

	secondReading := models.TelemetryReading{
		DeviceID: "esp32-lab",
		SensorID: "co2",
		Sensors: map[string]float64{
			"co2":         810,
			"temperature": 24,
		},
		CreatedAt: now.Add(1 * time.Second),
	}

	if err := service.ProcessTelemetry(context.Background(), secondReading); err != nil {
		t.Fatalf("expected no error, got %v", err)
	}

	if len(publisher.commands) != 1 {
		t.Fatalf("expected still 1 activation command while above max, got %d", len(publisher.commands))
	}
}

func TestTelemetryService_PersistsExecutionAttempts(t *testing.T) {
	t.Run("stores succeeded execution status", func(t *testing.T) {
		repository := &telemetryRepositoryStub{}
		publisher := &triggerPublisherStub{}
		triggerRepository := &triggerRepositoryStub{}
		service := NewTelemetryService(repository, nil)
		service.SetTriggerPublisher(publisher)
		service.SetTriggerRepository(triggerRepository)

		maxValue := 700.0
		err := service.SetSensorTrigger(context.Background(), "esp32-lab", "co2", models.SensorTrigger{Max: &maxValue})
		if err != nil {
			t.Fatalf("expected no error, got %v", err)
		}

		reading := models.TelemetryReading{
			DeviceID: "esp32-lab",
			SensorID: "co2",
			Sensors: map[string]float64{
				"co2": 800,
			},
			CreatedAt: time.Now().UTC(),
		}

		err = service.ProcessTelemetry(context.Background(), reading)
		if err != nil {
			t.Fatalf("expected no error, got %v", err)
		}

		if len(triggerRepository.executions) != 1 {
			t.Fatalf("expected 1 persisted execution, got %d", len(triggerRepository.executions))
		}

		execution := triggerRepository.executions[0]
		if execution.Status != models.IrrigationExecutionStatusSucceeded {
			t.Fatalf("expected status %q, got %q", models.IrrigationExecutionStatusSucceeded, execution.Status)
		}

		if execution.RuleID != "above_max" {
			t.Fatalf("expected rule id %q, got %q", "above_max", execution.RuleID)
		}

		if execution.ErrorMessage != nil {
			t.Fatalf("expected nil error message for succeeded execution, got %q", *execution.ErrorMessage)
		}
	})

	t.Run("stores failed execution error details", func(t *testing.T) {
		repository := &telemetryRepositoryStub{}
		publisher := &triggerPublisherStub{err: errors.New("broker unavailable")}
		triggerRepository := &triggerRepositoryStub{}
		service := NewTelemetryService(repository, nil)
		service.SetTriggerPublisher(publisher)
		service.SetTriggerRepository(triggerRepository)

		maxValue := 700.0
		err := service.SetSensorTrigger(context.Background(), "esp32-lab", "co2", models.SensorTrigger{Max: &maxValue})
		if err != nil {
			t.Fatalf("expected no error, got %v", err)
		}

		reading := models.TelemetryReading{
			DeviceID: "esp32-lab",
			SensorID: "co2",
			Sensors: map[string]float64{
				"co2": 800,
			},
			CreatedAt: time.Now().UTC(),
		}

		err = service.ProcessTelemetry(context.Background(), reading)
		if err != nil {
			t.Fatalf("expected no error, got %v", err)
		}

		if len(triggerRepository.executions) != 1 {
			t.Fatalf("expected 1 persisted execution, got %d", len(triggerRepository.executions))
		}

		execution := triggerRepository.executions[0]
		if execution.Status != models.IrrigationExecutionStatusFailed {
			t.Fatalf("expected status %q, got %q", models.IrrigationExecutionStatusFailed, execution.Status)
		}

		if execution.ErrorMessage == nil {
			t.Fatalf("expected execution error details to be persisted")
		}

		if *execution.ErrorMessage != "broker unavailable" {
			t.Fatalf("expected error message %q, got %q", "broker unavailable", *execution.ErrorMessage)
		}
	})
}

func TestTelemetryService_UnconfirmedActivationIsReconciled(t *testing.T) {
	for name, late := range map[string]error{"late acknowledgement": nil, "never confirmed": errors.New("connection lost")} {
		t.Run(name, func(t *testing.T) {
			outcome, waited := make(chan error), make(chan struct{})
			publisher := &triggerPublisherStub{err: &outbound.UnconfirmedActivationError{
				Cause: errors.New("no broker acknowledgement"),
				AwaitConfirmation: func() error {
					defer close(waited)
					return <-outcome
				},
			}}
			triggerRepository := &triggerRepositoryStub{confirmed: make(chan uint64, 1)}
			service := NewTelemetryService(&telemetryRepositoryStub{}, nil)
			service.SetTriggerPublisher(publisher)
			service.SetTriggerRepository(triggerRepository)

			ctx, cancel := context.WithCancel(context.Background())
			service.publishActivationCommand(ctx, domaintrigger.ActivationCommand{DeviceID: "pump-1", Trigger: "above_max"}, "reason")
			cancel() // The request is over by the time the acknowledgement arrives.

			if len(triggerRepository.executions) != 1 || triggerRepository.executions[0].Status != models.IrrigationExecutionStatusUnknown {
				t.Fatalf("expected one execution with an unknown outcome, got %+v", triggerRepository.executions)
			}

			outcome <- late
			<-waited
			select {
			case id := <-triggerRepository.confirmed:
				if late != nil || id != 1 {
					t.Fatalf("unexpected confirmation of execution %d", id)
				}
			case <-time.After(200 * time.Millisecond):
				if late == nil {
					t.Fatal("a late acknowledgement must confirm the execution")
				}
			}
		})
	}
}

func TestTelemetryService_FuzzyHTTPAction(t *testing.T) {
	repository := &telemetryRepositoryStub{}
	service := NewTelemetryService(repository, nil)

	received := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		received++
		if r.Method != http.MethodPost {
			t.Fatalf("expected POST request, got %s", r.Method)
		}
		w.WriteHeader(http.StatusNoContent)
	}))
	defer server.Close()

	service.SetHTTPClient(server.Client())

	fuzzyTrigger := fuzzy.FuzzyTrigger{
		MembershipFunctions: []fuzzy.MembershipFunction{
			{Name: "hot", Sensor: "temperature", Type: "triangle", Parameters: []float64{20, 30, 40}},
		},
		Rules: []fuzzy.Rule{
			{
				Name:       "send_webhook",
				Conditions: []fuzzy.Condition{{Sensor: "temperature", Membership: "hot"}},
				Operator:   "AND",
				Action: fuzzy.Action{
					Type:   "http",
					Value:  1,
					URL:    server.URL,
					Method: "POST",
				},
			},
		},
	}

	data, err := json.Marshal(fuzzyTrigger)
	if err != nil {
		t.Fatalf("expected marshaled fuzzy trigger, got %v", err)
	}

	err = service.SetSensorTrigger(context.Background(), "esp32-lab", "temperature", models.SensorTrigger{FuzzyConfig: data})
	if err != nil {
		t.Fatalf("expected no error setting fuzzy trigger, got %v", err)
	}

	err = service.ProcessTelemetry(context.Background(), models.TelemetryReading{
		DeviceID: "esp32-lab",
		SensorID: "temperature",
		Sensors: map[string]float64{
			"temperature": 35,
		},
		CreatedAt: time.Now().UTC(),
	})
	if err != nil {
		t.Fatalf("expected no error processing telemetry, got %v", err)
	}

	if received != 1 {
		t.Fatalf("expected 1 outbound webhook request, got %d", received)
	}
}
