package mqtt

import (
	"context"
	"errors"
	"testing"
	"time"

	"agronode/backend/internal/application/ports/outbound"
	domaintrigger "agronode/backend/internal/domain/trigger"
	paho "github.com/eclipse/paho.mqtt.golang"
)

type tokenStub struct {
	done chan struct{}
	err  error
}

func (token *tokenStub) Wait() bool            { <-token.done; return true }
func (token *tokenStub) Done() <-chan struct{} { return token.done }
func (token *tokenStub) Error() error          { return token.err }
func (token *tokenStub) WaitTimeout(timeout time.Duration) bool {
	select {
	case <-token.done:
		return true
	case <-time.After(timeout):
		return false
	}
}

type pahoClientStub struct {
	paho.Client
	token     *tokenStub
	onPublish func()
}

func (stub *pahoClientStub) IsConnectionOpen() bool { return true }
func (stub *pahoClientStub) Publish(string, byte, bool, interface{}) paho.Token {
	if stub.onPublish != nil {
		stub.onPublish()
	}
	return stub.token
}

func newPublishingClient(token *tokenStub) (*Client, *pahoClientStub) {
	client := NewClient("", "", "agronode/%s/activation", testLogger(), nil)
	client.publishTimeout = 10 * time.Millisecond
	stub := &pahoClientStub{token: token}
	client.client = stub
	return client, stub
}

var testCommand = domaintrigger.ActivationCommand{DeviceID: "pump-1"}

func TestPublishActivationCommand_CompletedToken(t *testing.T) {
	cases := map[string]struct {
		tokenErr        error
		reconnect       bool
		wantErr         bool
		wantUnconfirmed bool
	}{
		"acknowledged":             {},
		"never sent":               {tokenErr: paho.ErrNotConnected, wantErr: true},
		"connection lost":          {tokenErr: errors.New("connection lost before Publish completed"), wantErr: true, wantUnconfirmed: true},
		"completed by a reconnect": {reconnect: true, wantErr: true, wantUnconfirmed: true},
	}
	for name, testCase := range cases {
		t.Run(name, func(t *testing.T) {
			token := &tokenStub{done: make(chan struct{}), err: testCase.tokenErr}
			close(token.done)
			client, stub := newPublishingClient(token)
			if testCase.reconnect {
				stub.onPublish = client.publishes.connectionLost
			}

			err := client.PublishActivationCommand(context.Background(), testCommand)
			var unconfirmed *outbound.UnconfirmedActivationError
			if (err != nil) != testCase.wantErr || errors.As(err, &unconfirmed) != testCase.wantUnconfirmed {
				t.Fatalf("unexpected result: %#v", err)
			}
		})
	}
}

func TestPublishActivationCommand_TimeoutCanBeConfirmedLater(t *testing.T) {
	for name, reconnect := range map[string]bool{"late acknowledgement": false, "reconnect": true} {
		t.Run(name, func(t *testing.T) {
			token := &tokenStub{done: make(chan struct{})}
			client, _ := newPublishingClient(token)

			err := client.PublishActivationCommand(context.Background(), testCommand)
			var unconfirmed *outbound.UnconfirmedActivationError
			if !errors.As(err, &unconfirmed) || unconfirmed.AwaitConfirmation == nil {
				t.Fatalf("a timeout must be reported as unconfirmed, got %#v", err)
			}

			if reconnect {
				client.publishes.connectionLost()
			}
			close(token.done)
			if !reconnect {
				// A reconnect after the acknowledgement must not hide it.
				client.publishes.connectionLost()
			}
			if err := unconfirmed.AwaitConfirmation(); (err != nil) != reconnect {
				t.Fatalf("unexpected outcome: %v", err)
			}
			if len(client.publishes.pending) != 0 {
				t.Fatal("a finished publish must not stay tracked")
			}
		})
	}
}

func TestPublishActivationCommand_ConfirmationWaitIsBounded(t *testing.T) {
	for name, stop := range map[string]bool{"timeout": false, "client stopped": true} {
		t.Run(name, func(t *testing.T) {
			client, _ := newPublishingClient(&tokenStub{done: make(chan struct{})})
			client.confirmationTimeout = 10 * time.Millisecond
			if stop {
				client.confirmationTimeout = time.Hour
			}

			var unconfirmed *outbound.UnconfirmedActivationError
			if err := client.PublishActivationCommand(context.Background(), testCommand); !errors.As(err, &unconfirmed) {
				t.Fatalf("expected an unconfirmed publish, got %v", err)
			}
			result := make(chan error, 1)
			go func() { result <- unconfirmed.AwaitConfirmation() }()
			if stop {
				close(client.stopped)
			}

			select {
			case err := <-result:
				if err == nil || len(client.publishes.pending) != 0 {
					t.Fatalf("expected an abandoned wait, got %v with %d tracked", err, len(client.publishes.pending))
				}
			case <-time.After(5 * time.Second):
				t.Fatal("the confirmation wait did not end")
			}
		})
	}
}

func TestPublishActivationCommand_BlockedPublishSharesTheDeadline(t *testing.T) {
	client, stub := newPublishingClient(&tokenStub{done: make(chan struct{})})
	client.publishTimeout = 300 * time.Millisecond
	stub.onPublish = func() { time.Sleep(client.publishTimeout) }

	start := time.Now()
	if err := client.PublishActivationCommand(context.Background(), testCommand); err == nil {
		t.Fatal("expected an unconfirmed publish")
	}
	if elapsed := time.Since(start); elapsed >= 2*client.publishTimeout {
		t.Fatalf("the acknowledgement wait must not start a new timeout, took %s", elapsed)
	}
}
