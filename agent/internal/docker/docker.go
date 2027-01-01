// Package docker reads the containers and their load from the Docker socket.
// The only things it changes are start, stop and restart of a listed container.
package docker

import (
	"context"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"slices"
	"strings"
	"sync"
	"time"
)

// Container is what Lamplight is told. Environment variables, mounts and
// foreign labels never leave the host.
type Container struct {
	ID        string            `json:"id"`
	Name      string            `json:"name"`
	Image     string            `json:"image"`
	State     string            `json:"state"`
	Unhealthy bool              `json:"unhealthy"`
	Project   string            `json:"project"`
	Service   string            `json:"service"`
	Labels    map[string]string `json:"labels"`
	Ports     []int             `json:"ports"`
	// TCP says which published port leads to which port inside.
	TCP []Mapping `json:"tcp"`
	// The container whose network it shares.
	Via string `json:"via,omitempty"`
	// Whether a newer image waits; nil until someone asked.
	Update *bool   `json:"update,omitempty"`
	CPU    float64 `json:"cpu"`
	RAM    uint64  `json:"ram"`
	Disk   float64 `json:"disk"`
	Net    float64 `json:"net"`
}

// Mapping is one published TCP port.
type Mapping struct {
	Private int `json:"private"`
	Public  int `json:"public"`
}

// Report is one look at the host.
type Report struct {
	CPUs       int         `json:"cpus"`
	Memory     uint64      `json:"memory"`
	Containers []Container `json:"containers"`
	Checked    int64       `json:"checked,omitempty"` // Unix milliseconds
	OS         string      `json:"-"`
}

type listed struct {
	ID     string `json:"Id"`
	Names  []string
	Image  string
	State  string
	Status string

	ImageID    string
	HostConfig struct{ NetworkMode string }

	Labels map[string]string
	Ports  []struct {
		PrivatePort, PublicPort int
		Type                    string
	}
}

type stats struct {
	CPU struct {
		Usage struct {
			Total uint64 `json:"total_usage"`
		} `json:"cpu_usage"`
	} `json:"cpu_stats"`
	Memory struct {
		Usage uint64            `json:"usage"`
		Stats map[string]uint64 `json:"stats"`
	} `json:"memory_stats"`
	Networks map[string]struct {
		Rx uint64 `json:"rx_bytes"`
		Tx uint64 `json:"tx_bytes"`
	} `json:"networks"`
	Blkio struct {
		Bytes []struct{ Value uint64 } `json:"io_service_bytes_recursive"`
	} `json:"blkio_stats"`
}

// sample holds the counters, which only mean something next to the previous one.
type sample struct {
	at             time.Time
	cpu, disk, net uint64
}

// Client talks to one Docker daemon.
type Client struct {
	http *http.Client
	base string

	mu   sync.Mutex
	last map[string]sample
	ids  []string
	// Newer images by the name a container was made from, and when that was looked up.
	newer    map[string]bool
	checked  int64
	checking bool
}

// New returns a client for the socket at path.
func New(path string) *Client {
	dial := func(ctx context.Context, _, _ string) (net.Conn, error) {
		return (&net.Dialer{}).DialContext(ctx, "unix", path)
	}
	return &Client{
		http: &http.Client{Transport: &http.Transport{DialContext: dial, MaxIdleConnsPerHost: 8}, Timeout: time.Minute},
		base: "http://docker",
		last: map[string]sample{},
	}
}

func (c *Client) do(ctx context.Context, method, path string, into any) error {
	req, err := http.NewRequestWithContext(ctx, method, c.base+path, nil)
	if err != nil {
		return err
	}
	res, err := c.http.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	// 304: already in the wanted state.
	if res.StatusCode >= 300 && res.StatusCode != http.StatusNotModified {
		return fmt.Errorf("docker %s %s: %s", method, path, res.Status)
	}
	if into == nil {
		return nil
	}
	return json.NewDecoder(res.Body).Decode(into)
}

// Report lists all containers with their load since the previous call.
func (c *Client) Report(ctx context.Context) (Report, error) {
	var info struct {
		NCPU            int
		MemTotal        uint64
		OperatingSystem string
	}
	if err := c.do(ctx, "GET", "/info", &info); err != nil {
		return Report{}, err
	}
	var all []listed
	if err := c.do(ctx, "GET", "/containers/json?all=1", &all); err != nil {
		return Report{}, err
	}

	out := Report{CPUs: info.NCPU, Memory: info.MemTotal, OS: info.OperatingSystem, Containers: make([]Container, len(all))}
	var wait sync.WaitGroup
	slots := make(chan struct{}, 8)
	ids := make([]string, len(all))
	for i, l := range all {
		ids[i] = l.ID
		out.Containers[i] = describe(l)
		if l.State != "running" {
			continue
		}
		wait.Add(1)
		slots <- struct{}{}
		go func(box *Container) {
			defer wait.Done()
			defer func() { <-slots }()
			var s stats
			// A container that just stopped has no stats; it stays at zero.
			if c.do(ctx, "GET", "/containers/"+box.ID+"/stats?stream=false&one-shot=true", &s) == nil {
				c.load(box, s, time.Now(), info.NCPU)
			}
		}(&out.Containers[i])
	}
	wait.Wait()

	c.mu.Lock()
	defer c.mu.Unlock()
	c.ids = ids
	out.Checked = c.checked
	for i := range out.Containers {
		if newer, ok := c.newer[out.Containers[i].Image]; ok {
			out.Containers[i].Update = &newer
		}
	}
	for id := range c.last {
		if !slices.Contains(ids, id) {
			delete(c.last, id)
		}
	}
	return out, nil
}

func describe(l listed) Container {
	box := Container{
		ID: l.ID, Image: l.Image, State: l.State, Unhealthy: strings.Contains(l.Status, "(unhealthy)"),
		Project: l.Labels["com.docker.compose.project"], Service: l.Labels["com.docker.compose.service"],
		Labels: map[string]string{}, Ports: []int{}, TCP: []Mapping{},
	}
	if id, ok := strings.CutPrefix(l.HostConfig.NetworkMode, "container:"); ok {
		box.Via = id
	}
	if len(l.Names) > 0 {
		box.Name = strings.TrimPrefix(l.Names[0], "/")
	}
	for k, v := range l.Labels {
		if strings.HasPrefix(k, "lamplight.") {
			box.Labels[k] = v
		}
	}
	for _, p := range l.Ports {
		if p.PublicPort > 0 && !slices.Contains(box.Ports, p.PublicPort) {
			box.Ports = append(box.Ports, p.PublicPort)
		}
		// Docker lists a port once for IPv4 and once for IPv6.
		if m := (Mapping{p.PrivatePort, p.PublicPort}); p.PublicPort > 0 && p.Type == "tcp" && !slices.Contains(box.TCP, m) {
			box.TCP = append(box.TCP, m)
		}
	}
	slices.Sort(box.Ports)
	return box
}

func (c *Client) load(box *Container, s stats, now time.Time, cpus int) {
	cur := sample{at: now, cpu: s.CPU.Usage.Total}
	for _, n := range s.Networks {
		cur.net += n.Rx + n.Tx
	}
	for _, b := range s.Blkio.Bytes {
		cur.disk += b.Value
	}
	// Cached files that can be dropped are not memory the container needs.
	if cache := s.Memory.Stats["inactive_file"]; cache < s.Memory.Usage {
		box.RAM = s.Memory.Usage - cache
	}

	c.mu.Lock()
	defer c.mu.Unlock()
	prev, ok := c.last[box.ID]
	c.last[box.ID] = cur
	seconds := now.Sub(prev.at).Seconds()
	if !ok || seconds <= 0 {
		return
	}
	// Counters start again at zero when a container restarts.
	rate := func(a, b uint64) float64 {
		if b < a {
			return 0
		}
		return float64(b-a) / seconds
	}
	box.CPU = rate(prev.cpu, cur.cpu) / 1e9 / float64(max(cpus, 1)) * 100
	box.Disk = rate(prev.disk, cur.disk)
	box.Net = rate(prev.net, cur.net)
}

// Updates is the command that looks for newer images.
const Updates = "updates"

// look compares every image with what its registry offers now. Docker itself
// asks, and only for the fingerprint: nothing is downloaded or changed.
func (c *Client) look(ctx context.Context) error {
	c.mu.Lock()
	busy := c.checking
	c.checking = true
	c.mu.Unlock()
	if busy {
		return nil
	}
	defer func() { c.mu.Lock(); c.checking = false; c.mu.Unlock() }()
	var all []listed
	if err := c.do(ctx, "GET", "/containers/json?all=1", &all); err != nil {
		return err
	}
	newer := map[string]bool{}
	for _, l := range all {
		// An image without a name or pinned to a fingerprint has no newer one.
		if _, seen := newer[l.Image]; seen || l.Image == "" || strings.Contains(l.Image, "sha256:") {
			continue
		}
		var have struct{ RepoDigests []string }
		var offered struct{ Descriptor struct{ Digest string } }
		if c.do(ctx, "GET", "/images/"+l.ImageID+"/json", &have) != nil || len(have.RepoDigests) == 0 ||
			c.do(ctx, "GET", "/distribution/"+l.Image+"/json", &offered) != nil || offered.Descriptor.Digest == "" {
			continue
		}
		newer[l.Image] = !slices.ContainsFunc(have.RepoDigests, func(d string) bool { return strings.HasSuffix(d, "@"+offered.Descriptor.Digest) })
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	c.newer, c.checked = newer, time.Now().UnixMilli()
	return nil
}

// Run starts, stops or restarts a container from the last report, or looks for newer images.
func (c *Client) Run(ctx context.Context, action, id string) error {
	if action == Updates {
		return c.look(ctx)
	}
	if action != "start" && action != "stop" && action != "restart" {
		return fmt.Errorf("unknown action %q", action)
	}
	c.mu.Lock()
	known := slices.Contains(c.ids, id)
	c.mu.Unlock()
	if !known {
		return fmt.Errorf("unknown container")
	}
	return c.do(ctx, "POST", "/containers/"+id+"/"+action, nil)
}
