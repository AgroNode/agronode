package mqtt

import (
	"errors"
	"sync"

	paho "github.com/eclipse/paho.mqtt.golang"
)

var errAcknowledgementLost = errors.New("connection lost before the broker acknowledgement")

// publishTracker tells real broker acknowledgements from tokens that paho completes on its own: after a reconnect
// it sends unacknowledged messages again under new tokens and completes the old ones without an error.
type publishTracker struct {
	mu         sync.Mutex
	reconnects uint64
	pending    map[*trackedPublish]struct{}
}

type trackedPublish struct {
	token paho.Token
	lost  bool
}

func (tracker *publishTracker) track(publish func() paho.Token) *trackedPublish {
	tracker.mu.Lock()
	reconnectsBefore := tracker.reconnects
	tracker.mu.Unlock()

	// Publish can block, so it runs without the lock. After a reconnect in the meantime the token proves nothing.
	tracked := &trackedPublish{token: publish()}

	tracker.mu.Lock()
	defer tracker.mu.Unlock()
	tracked.lost = tracker.reconnects != reconnectsBefore
	if tracker.pending == nil {
		tracker.pending = make(map[*trackedPublish]struct{})
	}
	tracker.pending[tracked] = struct{}{}
	return tracked
}

// connectionLost must run before a reconnect attempt. The old connection is fully stopped by then, so a token
// that is complete was acknowledged, and any other token can no longer be.
func (tracker *publishTracker) connectionLost() {
	tracker.mu.Lock()
	defer tracker.mu.Unlock()
	tracker.reconnects++
	for tracked := range tracker.pending {
		if !tokenCompleted(tracked.token) {
			tracked.lost = true
		}
	}
}

// outcome stops tracking a publish with a completed token and returns nil only if the broker acknowledged it.
func (tracker *publishTracker) outcome(tracked *trackedPublish) error {
	tracker.forget(tracked)
	if err := tracked.token.Error(); err != nil {
		return err
	}
	if tracked.lost {
		return errAcknowledgementLost
	}
	return nil
}

// forget stops tracking a publish; its lost flag does not change afterwards.
func (tracker *publishTracker) forget(tracked *trackedPublish) {
	tracker.mu.Lock()
	defer tracker.mu.Unlock()
	delete(tracker.pending, tracked)
}

func tokenCompleted(token paho.Token) bool {
	select {
	case <-token.Done():
		return true
	default:
		return false
	}
}
