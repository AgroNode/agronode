package outbound

import (
	"context"

	domaintrigger "agronode/backend/internal/domain/trigger"
)

// ActivationPublisher sends commands to devices. An *UnconfirmedActivationError means that the command
// may still reach the device; any other error means that it was not sent.
type ActivationPublisher interface {
	PublishActivationCommand(context.Context, domaintrigger.ActivationCommand) error
}

// UnconfirmedActivationError reports a command that was handed over for delivery but not acknowledged.
type UnconfirmedActivationError struct {
	Cause error
	// AwaitConfirmation blocks until the outcome is final: nil means that the command was acknowledged after all,
	// an error that it will never be known. It is nil itself when there is nothing left to wait for.
	AwaitConfirmation func() error
}

func (err *UnconfirmedActivationError) Error() string { return err.Cause.Error() }

func (err *UnconfirmedActivationError) Unwrap() error { return err.Cause }
