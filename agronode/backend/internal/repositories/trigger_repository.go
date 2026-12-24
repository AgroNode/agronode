package repositories

import (
	"context"

	"agronode/backend/internal/models"
)

type TriggerRepository interface {
	Upsert(context context.Context, deviceID, sensorID string, trigger models.SensorTrigger) error
	GetByDeviceAndSensor(context context.Context, deviceID, sensorID string) (models.SensorTrigger, error)
	ListByDeviceID(context context.Context, deviceID string) (map[string]models.SensorTrigger, error)
	DeleteByDeviceAndSensor(context context.Context, deviceID, sensorID string) error
	// SaveExecution returns the ID of the stored execution.
	SaveExecution(context context.Context, execution models.IrrigationExecution) (uint64, error)
	// ConfirmExecution marks an execution with an unknown outcome as succeeded.
	ConfirmExecution(context context.Context, executionID uint64) error
	ListExecutionsByDeviceID(context context.Context, deviceID string, dateRange DateRange) ([]models.IrrigationExecution, error)
}
