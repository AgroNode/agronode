package handlers

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"time"

	"agronode/backend/internal/models"
	"agronode/backend/internal/repositories"
	"agronode/backend/internal/tenancy"
	"github.com/gin-gonic/gin"
	"github.com/gorilla/websocket"
)

type TelemetryRealtimeHub interface {
	Subscribe() chan models.TelemetryReading
	Unsubscribe(chan models.TelemetryReading)
	SubscribeDeviceEvents() chan models.DeviceStatusEvent
	UnsubscribeDeviceEvents(chan models.DeviceStatusEvent)
}

type realtimeHandler struct {
	logger   *slog.Logger
	hub      TelemetryRealtimeHub
	devices  realtimeDeviceLookup
	upgrader websocket.Upgrader
}

type realtimeDeviceLookup interface {
	GetDevice(context.Context, string) (*models.Device, error)
}

func RegisterRealtimeRoutes(router *gin.Engine, logger *slog.Logger, hub TelemetryRealtimeHub, devices realtimeDeviceLookup) {
	handler := &realtimeHandler{
		logger:  logger,
		hub:     hub,
		devices: devices,
		upgrader: websocket.Upgrader{
			ReadBufferSize:  1024,
			WriteBufferSize: 1024,
			CheckOrigin: func(request *http.Request) bool {
				return true
			},
		},
	}

	router.GET("/ws/telemetry", handler.streamTelemetry)
	router.GET("/ws/devices", handler.streamDeviceEvents)
}

func (handler *realtimeHandler) authorizedScope(ctx *gin.Context) (context.Context, error) {
	role, ok := tenancy.UserRoleFromContext(ctx.Request.Context())
	if !ok || (role != models.UserRoleAdmin && role != models.UserRoleOrganization) {
		return nil, errors.New("authenticated role required")
	}
	if role != models.UserRoleAdmin {
		if _, ok := tenancy.OrganizationIDFromContext(ctx.Request.Context()); !ok {
			return nil, errors.New("authenticated organization required")
		}
	}
	return requestContextWithOrganizationScope(ctx)
}

// realtimeAccessValidator re-checks the subscriber's current account (existence,
// role and organization) against the identity retained in the context.
// It must return an error when the account was deleted, moved or demoted.
type realtimeAccessValidator interface {
	ValidateSubscriberAccess(context.Context) error
}

func (handler *realtimeHandler) canDeliver(ctx context.Context, deviceID string) (bool, error) {
	if validator, ok := handler.devices.(realtimeAccessValidator); ok {
		if err := validator.ValidateSubscriberAccess(ctx); err != nil {
			return false, err // Error closes the socket, revoking the subscription.
		}
	}
	if _, scoped := tenancy.OrganizationIDFromContext(ctx); !scoped {
		return true, nil // Only an authenticated, unscoped admin can reach this branch.
	}
	device, err := handler.devices.GetDevice(ctx, deviceID)
	if errors.Is(err, repositories.ErrDeviceNotFound) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	organizationID, _ := tenancy.OrganizationIDFromContext(ctx)
	return device != nil && device.OrganizationID != nil && *device.OrganizationID == organizationID, nil
}

func readUntilClosed(connection *websocket.Conn) <-chan struct{} {
	done := make(chan struct{})
	go func() {
		defer close(done)
		for {
			if _, _, err := connection.ReadMessage(); err != nil {
				return
			}
		}
	}()
	return done
}

func setWriteDeadline(ctx context.Context, connection *websocket.Conn) error {
	deadline := time.Now().Add(10 * time.Second)
	if sessionDeadline, ok := ctx.Deadline(); ok && sessionDeadline.Before(deadline) {
		deadline = sessionDeadline
	}
	return connection.SetWriteDeadline(deadline)
}

func (handler *realtimeHandler) streamTelemetry(context *gin.Context) {
	if handler.hub == nil || handler.devices == nil {
		context.JSON(http.StatusServiceUnavailable, gin.H{"error": "realtime hub unavailable"})
		return
	}

	scope, err := handler.authorizedScope(context)
	if err != nil {
		context.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	connection, err := handler.upgrader.Upgrade(context.Writer, context.Request, nil)
	if err != nil {
		if handler.logger != nil {
			handler.logger.Warn("websocket upgrade failed", "error", err)
		}
		return
	}

	connection.SetReadLimit(1024)
	connection.SetReadDeadline(time.Now().Add(60 * time.Second))
	connection.SetPongHandler(func(string) error {
		connection.SetReadDeadline(time.Now().Add(60 * time.Second))
		return nil
	})
	done := readUntilClosed(connection)

	channel := handler.hub.Subscribe()
	defer handler.hub.Unsubscribe(channel)
	defer connection.Close()

	pingTicker := time.NewTicker(30 * time.Second)
	defer pingTicker.Stop()

	for {
		select {
		case <-scope.Done():
			return
		case <-done:
			return
		case reading, ok := <-channel:
			if !ok {
				return
			}

			allowed, err := handler.canDeliver(scope, reading.DeviceID)
			if err != nil {
				if handler.logger != nil {
					handler.logger.Error("realtime device authorization failed", "deviceId", reading.DeviceID, "error", err)
				}
				return
			}
			if !allowed {
				continue
			}
			if scope.Err() != nil || setWriteDeadline(scope, connection) != nil {
				return
			}
			if writeErr := connection.WriteJSON(toTelemetryResponse(reading)); writeErr != nil {
				return
			}
		case <-pingTicker.C:
			if scope.Err() != nil || setWriteDeadline(scope, connection) != nil {
				return
			}
			if err := connection.WriteMessage(websocket.PingMessage, []byte("ping")); err != nil {
				return
			}
		}
	}
}

func (handler *realtimeHandler) streamDeviceEvents(context *gin.Context) {
	if handler.hub == nil || handler.devices == nil {
		context.JSON(http.StatusServiceUnavailable, gin.H{"error": "realtime hub unavailable"})
		return
	}

	scope, err := handler.authorizedScope(context)
	if err != nil {
		context.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	connection, err := handler.upgrader.Upgrade(context.Writer, context.Request, nil)
	if err != nil {
		if handler.logger != nil {
			handler.logger.Warn("websocket upgrade failed", "error", err)
		}
		return
	}

	connection.SetReadLimit(1024)
	connection.SetReadDeadline(time.Now().Add(60 * time.Second))
	connection.SetPongHandler(func(string) error {
		connection.SetReadDeadline(time.Now().Add(60 * time.Second))
		return nil
	})
	done := readUntilClosed(connection)

	channel := handler.hub.SubscribeDeviceEvents()
	defer handler.hub.UnsubscribeDeviceEvents(channel)
	defer connection.Close()

	pingTicker := time.NewTicker(30 * time.Second)
	defer pingTicker.Stop()

	for {
		select {
		case <-scope.Done():
			return
		case <-done:
			return
		case event, ok := <-channel:
			if !ok {
				return
			}

			allowed, err := handler.canDeliver(scope, event.DeviceID)
			if err != nil {
				if handler.logger != nil {
					handler.logger.Error("realtime device authorization failed", "deviceId", event.DeviceID, "error", err)
				}
				return
			}
			if !allowed {
				continue
			}
			if scope.Err() != nil || setWriteDeadline(scope, connection) != nil {
				return
			}
			if writeErr := connection.WriteJSON(event); writeErr != nil {
				return
			}
		case <-pingTicker.C:
			if scope.Err() != nil || setWriteDeadline(scope, connection) != nil {
				return
			}
			if err := connection.WriteMessage(websocket.PingMessage, []byte("ping")); err != nil {
				return
			}
		}
	}
}
