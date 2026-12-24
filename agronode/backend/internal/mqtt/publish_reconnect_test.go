package mqtt

import (
	"context"
	"errors"
	"net"
	"testing"
	"time"

	"agronode/backend/internal/application/ports/outbound"
	"github.com/eclipse/paho.mqtt.golang/packets"
)

// serveFakeBroker accepts connections and drops each one after its first publish, acknowledged or not.
func serveFakeBroker(listener net.Listener, acknowledge bool, connected chan<- struct{}) {
	for {
		connection, err := listener.Accept()
		if err != nil {
			return
		}
		go func() {
			defer connection.Close()
			for {
				packet, err := packets.ReadPacket(connection)
				if err != nil {
					return
				}
				switch received := packet.(type) {
				case *packets.ConnectPacket:
					_ = packets.NewControlPacket(packets.Connack).Write(connection)
				case *packets.SubscribePacket:
					reply := packets.NewControlPacket(packets.Suback).(*packets.SubackPacket)
					reply.MessageID, reply.ReturnCodes = received.MessageID, []byte{1}
					_ = reply.Write(connection)
					connected <- struct{}{}
				case *packets.PublishPacket:
					if acknowledge {
						reply := packets.NewControlPacket(packets.Puback).(*packets.PubackPacket)
						reply.MessageID = received.MessageID
						_ = reply.Write(connection)
					}
					return
				}
			}
		}()
	}
}

// Runs against the real paho client, because the tracker depends on the order of its reconnect steps.
func TestPublishActivationCommand_RealClientReconnect(t *testing.T) {
	for name, acknowledge := range map[string]bool{"acknowledged before the drop": true, "dropped without acknowledgement": false} {
		t.Run(name, func(t *testing.T) {
			listener, err := net.Listen("tcp", "127.0.0.1:0")
			if err != nil {
				t.Fatal(err)
			}
			defer listener.Close()
			connected := make(chan struct{}, 100)
			go serveFakeBroker(listener, acknowledge, connected)

			client := NewClient("tcp://"+listener.Addr().String(), "agronode/+/telemetry", "agronode/%s/activation", testLogger(), nil)
			ctx, cancel := context.WithCancel(context.Background())
			finished := make(chan error, 1)
			go func() { finished <- client.Run(ctx) }()
			defer func() { cancel(); <-finished }()

			select {
			case <-connected:
			case <-time.After(5 * time.Second):
				t.Fatal("the client did not connect")
			}

			err = client.PublishActivationCommand(context.Background(), testCommand)
			var unconfirmed *outbound.UnconfirmedActivationError
			if acknowledge && err != nil {
				t.Fatalf("an acknowledged publish must succeed, got %v", err)
			}
			if !acknowledge && !errors.As(err, &unconfirmed) {
				t.Fatalf("a publish completed by a reconnect must stay unconfirmed, got %v", err)
			}
		})
	}
}
