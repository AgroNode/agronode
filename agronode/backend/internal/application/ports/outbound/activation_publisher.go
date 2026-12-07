package outbound

import (
	"context"

	domaintrigger "agronode/backend/internal/domain/trigger"
)

type ActivationPublisher interface {
	PublishActivationCommand(context.Context, domaintrigger.ActivationCommand) error
}
