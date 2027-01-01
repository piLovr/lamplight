package docker

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestReportAndRun(t *testing.T) {
	var posted []string
	daemon := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == "POST":
			posted = append(posted, r.URL.Path)
		case r.URL.Path == "/info":
			w.Write([]byte(`{"NCPU":4,"MemTotal":1000}`))
		case r.URL.Path == "/containers/json":
			w.Write([]byte(`[{"Id":"abc","Names":["/web"],"Image":"example/web","State":"running","Status":"Up (unhealthy)",
				"Labels":{"com.docker.compose.project":"demo","lamplight.name":"Web","secret.label":"hidden"},
				"Ports":[{"PublicPort":80},{"PublicPort":80},{"PublicPort":0}]}]`))
		default:
			w.Write([]byte(`{"memory_stats":{"usage":500,"stats":{"inactive_file":100}}}`))
		}
	}))
	defer daemon.Close()
	c := New("unused")
	c.http, c.base = daemon.Client(), daemon.URL

	if err := c.Run(context.Background(), "stop", "abc"); err == nil {
		t.Fatal("a container that was never listed must be refused")
	}
	r, err := c.Report(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	box := r.Containers[0]
	if box.Name != "web" || !box.Unhealthy || box.RAM != 400 || box.Project != "demo" || len(box.Ports) != 1 {
		t.Fatalf("unexpected: %+v", box)
	}
	if len(box.Labels) != 1 || box.Labels["lamplight.name"] != "Web" {
		t.Fatalf("labels: %v", box.Labels)
	}
	if err := c.Run(context.Background(), "kill", "abc"); err == nil {
		t.Fatal("only the fixed list of actions is allowed")
	}
	if err := c.Run(context.Background(), "restart", "abc"); err != nil || !strings.HasSuffix(posted[0], "/abc/restart") {
		t.Fatal(err, posted)
	}
}

func TestLooksForNewerImages(t *testing.T) {
	daemon := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "GET" {
			t.Errorf("looking must not change anything: %s %s", r.Method, r.URL.Path)
		}
		switch r.URL.Path {
		case "/info":
			w.Write([]byte(`{"NCPU":4,"MemTotal":1000,"OperatingSystem":"Example OS"}`))
		case "/containers/json":
			w.Write([]byte(`[{"Id":"a","Names":["/old"],"Image":"example/old:1","ImageID":"i1","State":"exited"},
				{"Id":"b","Names":["/new"],"Image":"example/new:1","ImageID":"i2","State":"exited","HostConfig":{"NetworkMode":"container:a"}},
				{"Id":"c","Names":["/own"],"Image":"own","ImageID":"i3","State":"exited"}]`))
		case "/images/i1/json", "/images/i2/json":
			w.Write([]byte(`{"RepoDigests":["example/x@sha256:one"]}`))
		case "/distribution/example/old:1/json":
			w.Write([]byte(`{"Descriptor":{"digest":"sha256:two"}}`))
		case "/distribution/example/new:1/json":
			w.Write([]byte(`{"Descriptor":{"digest":"sha256:one"}}`))
		default:
			w.Write([]byte(`{}`))
		}
	}))
	defer daemon.Close()
	c := New("unused")
	c.http, c.base = daemon.Client(), daemon.URL
	if err := c.Run(context.Background(), Updates, ""); err != nil {
		t.Fatal(err)
	}
	r, err := c.Report(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	old, fresh, own := r.Containers[0], r.Containers[1], r.Containers[2]
	if old.Update == nil || !*old.Update || fresh.Update == nil || *fresh.Update || own.Update != nil {
		t.Fatalf("updates: %v %v %v", old.Update, fresh.Update, own.Update)
	}
	if fresh.Via != "a" || r.Checked == 0 || r.OS != "Example OS" {
		t.Fatalf("unexpected: %+v", r)
	}
}
