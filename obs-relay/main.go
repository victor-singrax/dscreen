package main

import (
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"math"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/gorilla/websocket"
	"github.com/livekit/protocol/livekit"
	lksdk "github.com/livekit/server-sdk-go/v2"
	"github.com/pion/rtp"
	"github.com/pion/rtp/codecs"
	"github.com/pion/webrtc/v4"
	"github.com/pion/webrtc/v4/pkg/media/samplebuilder"
)

type bridge struct {
	api, host, publicOrigin, key, secret string
	http                                 *http.Client
	ingress                              *lksdk.IngressClient
}

func main() {
	b := bridge{
		api: os.Getenv("OBS_RELAY_API"), host: os.Getenv("LIVEKIT_INTERNAL_URL"),
		publicOrigin: os.Getenv("DISCORD_PUBLIC_ORIGIN"),
		key:          os.Getenv("LIVEKIT_API_KEY"), secret: os.Getenv("LIVEKIT_API_SECRET"),
		http: &http.Client{Timeout: 5 * time.Second},
	}
	if b.api == "" || b.host == "" || b.publicOrigin == "" || b.key == "" || b.secret == "" {
		log.Fatal("missing relay configuration")
	}
	b.ingress = lksdk.NewIngressClient(b.host, b.key, b.secret)
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	b.run(ctx)
}

func (b bridge) run(ctx context.Context) {
	var wg sync.WaitGroup
	active := map[string]context.CancelFunc{}
	tick := time.NewTicker(2 * time.Second)
	defer tick.Stop()
	defer func() {
		for _, cancel := range active {
			cancel()
		}
		wg.Wait()
	}()
	ended := make(chan string, 24)
	for {
		request, cancel := context.WithTimeout(ctx, 4*time.Second)
		list, err := b.ingress.ListIngress(request, &livekit.ListIngressRequest{})
		cancel()
		if err == nil {
			current := map[string]bool{}
			for _, input := range list.Items {
				if !strings.HasPrefix(input.RoomName, "discord-") || !strings.HasPrefix(input.Name, "dscreen-obs-") ||
					input.GetState().GetStatus() != livekit.IngressState_ENDPOINT_PUBLISHING {
					continue
				}
				id := input.IngressId
				current[id] = true
				if _, running := active[id]; running {
					continue
				}
				worker, cancel := context.WithCancel(ctx)
				active[id] = cancel
				wg.Go(func() {
					if err := b.forward(worker, input); err != nil && worker.Err() == nil {
						log.Printf("OBS relay interrupted: %v", err)
					}
					select {
					case ended <- id:
					case <-ctx.Done():
					}
				})
			}
			for id, cancel := range active {
				if !current[id] {
					cancel()
				}
			}
		} else if ctx.Err() == nil {
			log.Printf("OBS relay could not list inputs: %v", err)
		}
		waiting := true
		for waiting {
			select {
			case id := <-ended:
				if cancel := active[id]; cancel != nil {
					cancel()
					delete(active, id)
				}
			case <-tick.C:
				waiting = false
			case <-ctx.Done():
				return
			}
		}
	}
}

func (b bridge) relayToken(ctx context.Context, id string) (string, error) {
	body, err := json.Marshal(map[string]string{"id": id})
	if err != nil {
		return "", err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, b.api+"/internal/obs/relay-session", bytes.NewReader(body))
	if err != nil {
		return "", err
	}
	req.Header.Set("Authorization", "Bearer "+b.secret)
	req.Header.Set("Content-Type", "application/json")
	res, err := b.http.Do(req)
	if err != nil {
		return "", err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return "", fmt.Errorf("relay authorization returned %d", res.StatusCode)
	}
	var data struct{ Token string }
	if err := json.NewDecoder(res.Body).Decode(&data); err != nil {
		return "", err
	}
	if data.Token == "" {
		return "", errors.New("relay returned an empty token")
	}
	return data.Token, nil
}

type publisher struct {
	conn             *websocket.Conn
	mu               sync.Mutex
	video            *webrtc.TrackRemote
	videoParticipant *lksdk.RemoteParticipant
	audio            bool
	width, height    int
	started          bool
}

func (p *publisher) announce() error {
	var audio any
	if p.audio {
		audio = map[string]any{"codec": "opus", "sampleRate": 48000, "numberOfChannels": 2}
	}
	p.conn.SetWriteDeadline(time.Now().Add(time.Second))
	return p.conn.WriteJSON(map[string]any{
		"type": "start", "video": map[string]any{"codec": "vp8", "codedWidth": p.width, "codedHeight": p.height}, "audio": audio,
	})
}

func (p *publisher) write(kind byte, key bool, timestamp uint64, clock uint32, payload []byte, width, height int) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	if kind == 1 && key && (!p.started || p.width != width || p.height != height) {
		p.width, p.height, p.started = width, height, true
		if err := p.announce(); err != nil {
			return err
		}
	}
	if !p.started {
		return nil
	}
	data := make([]byte, 10+len(payload))
	data[0] = kind
	if key {
		data[1] = 1
	}
	binary.BigEndian.PutUint64(data[2:10], math.Float64bits(float64(timestamp)*1e6/float64(clock)))
	copy(data[10:], payload)
	p.conn.SetWriteDeadline(time.Now().Add(time.Second))
	return p.conn.WriteMessage(websocket.BinaryMessage, data)
}

func (b bridge) forward(parent context.Context, input *livekit.IngressInfo) error {
	ctx, stop := context.WithCancel(parent)
	defer stop()
	token, err := b.relayToken(ctx, input.IngressId)
	if err != nil {
		return err
	}
	relayURL := strings.Replace(b.api, "http", "ws", 1) + "/api/discord/relay"
	conn, _, err := websocket.DefaultDialer.DialContext(ctx, relayURL, http.Header{"Origin": {b.publicOrigin}})
	if err != nil {
		return err
	}
	defer conn.Close()
	conn.SetWriteDeadline(time.Now().Add(3 * time.Second))
	if err := conn.WriteJSON(map[string]string{"type": "join", "token": token}); err != nil {
		return err
	}
	conn.SetReadDeadline(time.Now().Add(5 * time.Second))
	var ready struct{ Type string }
	if err := conn.ReadJSON(&ready); err != nil {
		return err
	}
	if ready.Type != "ready" {
		return errors.New("relay did not acknowledge publisher")
	}
	conn.SetReadDeadline(time.Time{})
	p := &publisher{conn: conn}
	cb := lksdk.NewRoomCallback()
	cb.OnDisconnected = stop
	cb.OnTrackSubscribed = func(track *webrtc.TrackRemote, pub *lksdk.RemoteTrackPublication, participant *lksdk.RemoteParticipant) {
		if participant.Identity() != input.ParticipantIdentity {
			return
		}
		codec := track.Codec()
		var kind byte
		var depacketizer rtp.Depacketizer
		switch {
		case strings.EqualFold(codec.MimeType, webrtc.MimeTypeVP8) && pub.Source() == livekit.TrackSource_SCREEN_SHARE:
			kind, depacketizer = 1, &codecs.VP8Packet{}
			p.mu.Lock()
			p.video, p.videoParticipant = track, participant
			p.mu.Unlock()
		case strings.EqualFold(codec.MimeType, webrtc.MimeTypeOpus) && pub.Source() == livekit.TrackSource_SCREEN_SHARE_AUDIO:
			kind, depacketizer = 2, &codecs.OpusPacket{}
			p.mu.Lock()
			p.audio = true
			if p.started {
				if err := p.announce(); err != nil {
					stop()
				}
			}
			p.mu.Unlock()
		default:
			return
		}
		go func() {
			if err := readTrack(ctx, p, track, depacketizer, kind); err != nil && ctx.Err() == nil {
				stop()
			}
		}()
	}
	cb.OnParticipantDisconnected = func(participant *lksdk.RemoteParticipant) {
		if participant.Identity() == input.ParticipantIdentity {
			stop()
		}
	}
	room, err := lksdk.ConnectToRoom(b.host, lksdk.ConnectInfo{
		APIKey: b.key, APISecret: b.secret, RoomName: input.RoomName, ParticipantIdentity: "relay-" + input.IngressId,
	}, cb)
	if err != nil {
		return err
	}
	defer room.Disconnect()

	go func() {
		defer stop()
		for {
			var message struct{ Type string }
			if err := conn.ReadJSON(&message); err != nil {
				return
			}
			if message.Type != "keyframe" {
				continue
			}
			p.mu.Lock()
			if p.video != nil && p.videoParticipant != nil {
				p.videoParticipant.WritePLI(p.video.SSRC())
			}
			p.mu.Unlock()
		}
	}()
	<-ctx.Done()
	return nil
}

func readTrack(ctx context.Context, p *publisher, track *webrtc.TrackRemote, depacketizer rtp.Depacketizer, kind byte) error {
	clock := track.Codec().ClockRate
	builder := samplebuilder.New(100, depacketizer, clock, samplebuilder.WithMaxTimeDelay(180*time.Millisecond))
	var elapsed uint64
	var previous uint32
	var initialized bool
	for ctx.Err() == nil {
		packet, _, err := track.ReadRTP()
		if err != nil {
			return err
		}
		builder.Push(packet)
		for sample := builder.Pop(); sample != nil; sample = builder.Pop() {
			if initialized {
				elapsed += uint64(sample.PacketTimestamp - previous)
			}
			initialized, previous = true, sample.PacketTimestamp
			if len(sample.Data) == 0 {
				continue
			}
			key := kind == 2
			var width, height int
			if kind == 1 {
				frame := sample.Data
				key = len(frame) >= 10 && frame[0]&1 == 0 && frame[3] == 0x9d && frame[4] == 0x01 && frame[5] == 0x2a
				if key {
					width = int(binary.LittleEndian.Uint16(frame[6:8]) & 0x3fff)
					height = int(binary.LittleEndian.Uint16(frame[8:10]) & 0x3fff)
					if width < 2 || width > 1920 || height < 2 || height > 1080 {
						continue
					}
				}
			}
			if err := p.write(kind, key, elapsed, clock, sample.Data, width, height); err != nil {
				return err
			}
		}
	}
	return nil
}
