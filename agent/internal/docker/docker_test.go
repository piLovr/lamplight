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
