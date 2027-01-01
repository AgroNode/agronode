package mqtt

import (
	"context"
	"crypto/tls"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"strconv"
	"strings"
	"sync"
	"time"

	"agronode/backend/internal/application/ports/inbound"
	"agronode/backend/internal/application/ports/outbound"
	domaintelemetry "agronode/backend/internal/domain/telemetry"
	domaintrigger "agronode/backend/internal/domain/trigger"
	"agronode/backend/internal/models"
	"agronode/backend/internal/repositories"
	"agronode/backend/internal/tenancy"
	paho "github.com/eclipse/paho.mqtt.golang"
	"golang.org/x/sync/singleflight"
)

// publishTimeout bounds the wait for a broker acknowledgement; it is shorter than the frontend's request timeout.
const publishTimeout = 5 * time.Second

// confirmationTimeout bounds the further wait for a late acknowledgement.
const confirmationTimeout = 2 * time.Minute

type DeviceMeta struct {
	Firmware string `json:"fw"`
	IP       string `json:"ip"`
	RSSI     int    `json:"rssi"`
	Uptime   uint64 `json:"uptime"`
	// Raw, so an unusable position never costs the reading it came with.
	GPS json.RawMessage `json:"gps"`
}

type TelemetryConsumer = inbound.TelemetryIngestor

type telemetryPayload struct {
	DeviceID  string             `json:"deviceId"`
	SensorID  string             `json:"sensorId"`
	Timestamp int64              `json:"timestamp"`
	Sensors   map[string]float64 `json:"sensors"`
	Meta      *DeviceMeta        `json:"meta"`
}

type activationCommandPayload struct {
	DeviceID  string  `json:"deviceId"`
	Trigger   string  `json:"trigger"`
	Sensor    string  `json:"sensor"`
	LimitType string  `json:"limitType"`
	Value     float64 `json:"value"`
	Threshold float64 `json:"threshold"`
	Activated bool    `json:"activated"`
	Timestamp int64   `json:"timestamp"`
}

type DeviceRegistrar interface {
	RegisterDevice(ctx context.Context, deviceID string, hardwareID string, deviceType string, firmwareVersion string, metadata models.DeviceMetadata, apiKey string, provisioningToken string, tags []string) (*models.Device, error)
}

type Client struct {
	brokerURL               string
	topic                   string
	username                string
	password                string
	tlsConfig               *tls.Config
	activationTopicTemplate string
	logger                  *slog.Logger
	consumer                TelemetryConsumer
	registrar               DeviceRegistrar
	defaultOrganizationID   uint
	client                  paho.Client
	publishTimeout          time.Duration
	confirmationTimeout     time.Duration
	publishes               publishTracker
	stopped                 chan struct{}
	stopOnce                sync.Once
	registrationGroup       singleflight.Group
	registrationMu          sync.RWMutex
	registrationCache       map[string]time.Time
	registrationCacheTTL    time.Duration
}

func NewClient(brokerURL, topic, activationTopicTemplate string, logger *slog.Logger, consumer TelemetryConsumer) *Client {
	return &Client{
		brokerURL:               brokerURL,
		topic:                   topic,
		activationTopicTemplate: activationTopicTemplate,
		logger:                  logger,
		consumer:                consumer,
		publishTimeout:          publishTimeout,
		confirmationTimeout:     confirmationTimeout,
		stopped:                 make(chan struct{}),
		registrationCache:       make(map[string]time.Time),
		registrationCacheTTL:    5 * time.Minute,
	}
}

func (client *Client) PublishActivationCommand(_ context.Context, command domaintrigger.ActivationCommand) error {
	if strings.TrimSpace(command.DeviceID) == "" {
		return fmt.Errorf("device id is required")
	}

	// IsConnected is also true while reconnecting, when a publish would wait for the broker.
	if client.client == nil || !client.client.IsConnectionOpen() {
		return fmt.Errorf("mqtt client is not connected")
	}

	topic := fmt.Sprintf(client.activationTopicTemplate, command.DeviceID)
	payloadBytes, err := json.Marshal(toActivationCommandPayload(command))
	if err != nil {
		return fmt.Errorf("marshal activation command: %w", err)
	}

	// Publish itself can block on a full outbound queue, so it shares the deadline with the acknowledgement.
	deadline := time.Now().Add(client.publishTimeout)
	pending := client.publishes.track(func() paho.Token {
		return client.client.Publish(topic, 1, false, payloadBytes)
	})
	if !client.waitForToken(pending.token, time.Until(deadline)) {
		return &outbound.UnconfirmedActivationError{
			Cause: fmt.Errorf("publish activation command: no broker acknowledgement within %s", client.publishTimeout),
			AwaitConfirmation: func() error {
				if !client.waitForToken(pending.token, client.confirmationTimeout) {
					client.publishes.forget(pending)
					return errors.New("gave up waiting for the broker acknowledgement")
				}
				return client.publishes.outcome(pending)
			},
		}
	}
	if err := client.publishes.outcome(pending); err != nil {
		err = fmt.Errorf("publish activation command: %w", err)
		if errors.Is(err, paho.ErrNotConnected) {
			return err
		}
		return &outbound.UnconfirmedActivationError{Cause: err}
	}

	if client.logger != nil {
		client.logger.Info("mqtt activation command published", "topic", topic, "deviceId", command.DeviceID, "trigger", command.Trigger)
	}

	return nil
}

// waitForToken reports whether the token completed before the timeout and before the client stopped.
func (client *Client) waitForToken(token paho.Token, timeout time.Duration) bool {
	timer := time.NewTimer(timeout)
	defer timer.Stop()

	select {
	case <-token.Done():
	case <-timer.C:
	case <-client.stopped:
	}
	return tokenCompleted(token)
}

func toActivationCommandPayload(command domaintrigger.ActivationCommand) activationCommandPayload {
	return activationCommandPayload{
		DeviceID:  command.DeviceID,
		Trigger:   command.Trigger,
		Sensor:    command.Sensor,
		LimitType: command.LimitType,
		Value:     command.Value,
		Threshold: command.Threshold,
		Activated: command.Activated,
		Timestamp: command.Timestamp,
	}
}

// SetCredentials sets the broker service-account login used when the broker requires authentication.
func (client *Client) SetCredentials(username string, password string) {
	client.username = username
	client.password = password
}

// SetTLSConfig sets the TLS settings for ssl:// broker URLs (e.g. a private CA pool).
func (client *Client) SetTLSConfig(config *tls.Config) {
	client.tlsConfig = config
}

func (client *Client) Run(runContext context.Context) error {
	defer client.stopOnce.Do(func() { close(client.stopped) })

	options := paho.NewClientOptions()
	options.AddBroker(client.brokerURL)
	options.SetClientID(fmt.Sprintf("agronode-backend-%d", time.Now().UnixNano()))
	if client.username != "" {
		options.SetUsername(client.username)
		options.SetPassword(client.password)
	}
	if client.tlsConfig != nil {
		options.SetTLSConfig(client.tlsConfig)
	}
	// Limits how long Publish can block; paho's default is 30 seconds.
	options.SetWriteTimeout(client.publishTimeout)
	options.SetAutoReconnect(true)
	options.SetConnectRetry(true)
	options.SetConnectRetryInterval(2 * time.Second)

	options.OnConnect = func(connectedClient paho.Client) {
		client.logger.Info("mqtt connected", "broker", client.brokerURL)

		token := connectedClient.Subscribe(client.topic, 1, client.handleMessage)
		token.Wait()
		if token.Error() != nil {
			client.logger.Error("mqtt subscribe failed", "topic", client.topic, "error", token.Error())
			return
		}

		client.logger.Info("mqtt subscribed", "topic", client.topic)
	}

	options.OnReconnecting = func(paho.Client, *paho.ClientOptions) {
		client.publishes.connectionLost()
	}

	options.OnConnectionLost = func(_ paho.Client, err error) {
		client.logger.Warn("mqtt connection lost", "error", err)
	}

	client.client = paho.NewClient(options)

	connectToken := client.client.Connect()
	connectToken.Wait()
	if connectToken.Error() != nil {
		return fmt.Errorf("mqtt connect: %w", connectToken.Error())
	}

	<-runContext.Done()

	if client.client.IsConnected() {
		client.client.Disconnect(250)
	}

	client.logger.Info("mqtt client stopped")
	return nil
}

func (client *Client) SetDeviceRegistrar(registrar DeviceRegistrar) {
	client.registrar = registrar
}

func (client *Client) SetDefaultOrganizationID(organizationID uint) {
	client.defaultOrganizationID = organizationID
}

// registerDevice registers new and unowned devices in the default organization.
// A device owned by another organization is reported as not found in that scope;
// since the message comes from the device itself and not from a user, it is then
// refreshed without a scope, which leaves its organization unchanged.
func (client *Client) registerDevice(ctx context.Context, deviceID, firmwareVersion string, metadata models.DeviceMetadata, tags []string) error {
	scopedContext := tenancy.WithOrganizationID(ctx, client.defaultOrganizationID)

	_, err := client.registrar.RegisterDevice(scopedContext, deviceID, "", "publisher", firmwareVersion, metadata, "", "", tags)
	if client.defaultOrganizationID != 0 && errors.Is(err, repositories.ErrDeviceNotFound) {
		_, err = client.registrar.RegisterDevice(ctx, deviceID, "", "publisher", firmwareVersion, metadata, "", "", tags)
	}

	return err
}

func (client *Client) ensureDeviceRegistration(ctx context.Context, deviceID string) error {
	// Check cache first
	client.registrationMu.RLock()
	cachedTime, exists := client.registrationCache[deviceID]
	client.registrationMu.RUnlock()

	if exists && time.Since(cachedTime) < client.registrationCacheTTL {
		return nil
	}

	// Use singleflight to ensure only one registration attempt per device
	_, err, _ := client.registrationGroup.Do(deviceID, func() (interface{}, error) {
		if err := client.registerDevice(ctx, deviceID, "", models.DeviceMetadata{}, nil); err != nil {
			return nil, err
		}

		// Update cache on successful registration
		client.registrationMu.Lock()
		if client.registrationCache == nil {
			client.registrationCache = make(map[string]time.Time)
		}
		client.registrationCache[deviceID] = time.Now()
		client.registrationMu.Unlock()

		return nil, nil
	})

	return err
}

func (client *Client) handleMessage(_ paho.Client, message paho.Message) {
	deviceID, err := extractDeviceIDFromTopic(message.Topic())
	if err != nil {
		client.logger.Warn("mqtt topic rejected", "topic", message.Topic(), "error", err)
		return
	}

	if strings.HasSuffix(message.Topic(), "/register") {
		if client.registrar == nil {
			client.logger.Warn("mqtt register dropped: no device registrar configured", "topic", message.Topic())
			return
		}

		registration, err := parseRegistrationPayload(message.Payload())
		if err != nil {
			client.logger.Warn("mqtt registration payload rejected", "topic", message.Topic(), "error", err)
			return
		}

		if strings.TrimSpace(registration.DeviceID) == "" {
			registration.DeviceID = deviceID
		}

		if err := client.registerDevice(context.Background(), registration.DeviceID, registration.FirmwareVersion, registration.Metadata, registration.Tags); err != nil {
			client.logger.Error("device registration from mqtt failed", "deviceId", registration.DeviceID, "error", err)
			return
		}

		client.logger.Info("device registered via mqtt", "deviceId", registration.DeviceID, "firmwareVersion", registration.FirmwareVersion)
		return
	}

	payload, err := parseTelemetryPayload(message.Payload())
	if err != nil {
		client.logger.Warn("mqtt payload rejected", "topic", message.Topic(), "error", err)
		return
	}

	if payload.DeviceID != "" && payload.DeviceID != deviceID {
		client.logger.Warn("mqtt payload device mismatch", "topicDeviceID", deviceID, "payloadDeviceID", payload.DeviceID)
	}

	createdAt := time.Now().UTC()
	if payload.Timestamp > 0 {
		createdAt = time.Unix(payload.Timestamp, 0).UTC()
	}
	reading := domaintelemetry.Reading{
		DeviceID:  deviceID,
		SensorID:  payload.SensorID,
		Sensors:   payload.Sensors,
		CreatedAt: createdAt,
	}
	if payload.Meta != nil {
		reading.Meta = &domaintelemetry.DeviceMetadata{
			Firmware: payload.Meta.Firmware,
			IP:       payload.Meta.IP,
			RSSI:     payload.Meta.RSSI,
			Uptime:   payload.Meta.Uptime,
			GPS:      parsePosition(payload.Meta.GPS),
		}
	}

	if client.registrar != nil {
		// Ensure device is registered synchronously before processing telemetry
		if err := client.ensureDeviceRegistration(context.Background(), deviceID); err != nil {
			client.logger.Error("device registration failed, telemetry dropped", "deviceId", deviceID, "error", err)
			return
		}
	}

	if client.consumer == nil {
		client.logger.Warn("mqtt message dropped: no service consumer configured", "topic", message.Topic())
		return
	}

	if err := client.consumer.IngestTelemetry(context.Background(), reading); err != nil {
		client.logger.Error("service layer forwarding failed", "topic", message.Topic(), "error", err)
		return
	}
}

type deviceRegistrationPayload struct {
	DeviceID        string                `json:"deviceId"`
	FirmwareVersion string                `json:"firmware"`
	Metadata        models.DeviceMetadata `json:"metadata"`
	Tags            []string              `json:"tags"`
}

func parseRegistrationPayload(payloadBytes []byte) (deviceRegistrationPayload, error) {
	var payload deviceRegistrationPayload
	if err := json.Unmarshal(payloadBytes, &payload); err != nil {
		return deviceRegistrationPayload{}, err
	}
	return payload, nil
}

func extractDeviceIDFromTopic(topic string) (string, error) {
	parts := strings.Split(topic, "/")
	if len(parts) != 3 {
		return "", fmt.Errorf("topic must contain exactly 3 segments")
	}

	if parts[0] != "agronode" {
		return "", fmt.Errorf("topic must start with agronode")
	}

	if parts[2] != "telemetry" && parts[2] != "register" && parts[2] != "status" {
		return "", fmt.Errorf("topic must match agronode/{deviceId}/telemetry, agronode/{deviceId}/status or agronode/{deviceId}/register")
	}

	deviceID := strings.TrimSpace(parts[1])
	if deviceID == "" {
		return "", fmt.Errorf("device id segment is empty")
	}

	return deviceID, nil
}

func parseTelemetryPayload(payloadBytes []byte) (telemetryPayload, error) {
	var raw map[string]json.RawMessage
	if err := json.Unmarshal(payloadBytes, &raw); err != nil {
		return telemetryPayload{}, err
	}

	payload := telemetryPayload{Sensors: map[string]float64{}}

	if deviceIDBytes, hasDeviceID := raw["deviceId"]; hasDeviceID {
		if err := json.Unmarshal(deviceIDBytes, &payload.DeviceID); err != nil {
			return telemetryPayload{}, fmt.Errorf("invalid deviceId: %w", err)
		}
	}

	if sensorIDBytes, hasSensorID := raw["sensorId"]; hasSensorID {
		if err := json.Unmarshal(sensorIDBytes, &payload.SensorID); err != nil {
			return telemetryPayload{}, fmt.Errorf("invalid sensorId: %w", err)
		}
	}

	if timestampBytes, hasTimestamp := raw["timestamp"]; hasTimestamp {
		timestamp, err := parseTimestamp(timestampBytes)
		if err != nil {
			return telemetryPayload{}, err
		}

		payload.Timestamp = timestamp
	}

	if sensorsBytes, hasSensors := raw["sensors"]; hasSensors {
		sensors, err := parseSensorsMap(sensorsBytes)
		if err != nil {
			return telemetryPayload{}, err
		}

		for key, value := range sensors {
			payload.Sensors[key] = value
		}
	}

	if metaBytes, hasMeta := raw["meta"]; hasMeta {
		var meta DeviceMeta
		if err := json.Unmarshal(metaBytes, &meta); err != nil {
			return telemetryPayload{}, fmt.Errorf("invalid meta object: %w", err)
		}
		payload.Meta = &meta
	}

	if len(payload.Sensors) == 0 {
		for key, valueBytes := range raw {
			if key == "deviceId" || key == "sensorId" || key == "timestamp" || key == "sensors" || key == "version" {
				continue
			}

			value, ok, err := parseNumericRaw(valueBytes)
			if err != nil {
				return telemetryPayload{}, fmt.Errorf("invalid numeric field %s: %w", key, err)
			}

			if ok {
				payload.Sensors[key] = value
			}
		}
	}

	return payload, nil
}

// parsePosition returns nil unless both coordinates are present and valid.
func parsePosition(raw json.RawMessage) *domaintelemetry.Position {
	var gps struct{ Lat, Lon *float64 }
	if len(raw) == 0 || json.Unmarshal(raw, &gps) != nil || gps.Lat == nil || gps.Lon == nil {
		return nil
	}
	position := domaintelemetry.Position{Lat: *gps.Lat, Lon: *gps.Lon}
	if !position.IsValid() {
		return nil
	}
	return &position
}

func parseTimestamp(rawTimestamp json.RawMessage) (int64, error) {
	var asInt int64
	if err := json.Unmarshal(rawTimestamp, &asInt); err == nil {
		return asInt, nil
	}

	var asFloat float64
	if err := json.Unmarshal(rawTimestamp, &asFloat); err == nil {
		return int64(asFloat), nil
	}

	var asString string
	if err := json.Unmarshal(rawTimestamp, &asString); err == nil {
		parsedValue, parseErr := strconv.ParseInt(strings.TrimSpace(asString), 10, 64)
		if parseErr != nil {
			return 0, fmt.Errorf("invalid timestamp string")
		}

		return parsedValue, nil
	}

	return 0, fmt.Errorf("invalid timestamp format")
}

func parseSensorsMap(rawSensors json.RawMessage) (map[string]float64, error) {
	var sensorsRaw map[string]json.RawMessage
	if err := json.Unmarshal(rawSensors, &sensorsRaw); err != nil {
		return nil, fmt.Errorf("invalid sensors object: %w", err)
	}

	sensors := make(map[string]float64, len(sensorsRaw))
	for key, valueBytes := range sensorsRaw {
		value, ok, err := parseNumericRaw(valueBytes)
		if err != nil {
			return nil, fmt.Errorf("invalid sensor %s: %w", key, err)
		}

		if ok {
			sensors[key] = value
		}
	}

	return sensors, nil
}

func parseNumericRaw(rawValue json.RawMessage) (float64, bool, error) {
	var asFloat float64
	if err := json.Unmarshal(rawValue, &asFloat); err == nil {
		return asFloat, true, nil
	}

	var asString string
	if err := json.Unmarshal(rawValue, &asString); err == nil {
		parsedValue, parseErr := strconv.ParseFloat(strings.TrimSpace(asString), 64)
		if parseErr != nil {
			return 0, false, fmt.Errorf("not a number")
		}

		return parsedValue, true, nil
	}

	return 0, false, nil
}
