package probe

import (
	"bytes"
	"encoding/binary"
	"testing"
)

func record(t *testing.T, h header, path string) []byte {
	t.Helper()
	var b bytes.Buffer
	if err := binary.Write(&b, binary.NativeEndian, h); err != nil {
		t.Fatal(err)
	}
	return append(b.Bytes()[:headerSize], path...)
}

func TestDecodeFileEvent(t *testing.T) {
	h := header{Cgroup: 7, Dev: 42, PID: 100, Kind: uint32(Open)}
	copy(h.Comm[:], "reader")

	e, err := Decode(record(t, h, "film.mkv\x00Movies\x00share\x00"))
	if err != nil {
		t.Fatal(err)
	}
	if e.Path != "/share/Movies/film.mkv" || e.Comm != "reader" || e.Cgroup != 7 || e.Kind != Open {
		t.Fatalf("unexpected event: %+v", e)
	}
}

func TestDecodeTruncatedPath(t *testing.T) {
	e, err := Decode(record(t, header{Kind: uint32(Read), Truncated: 1}, "b\x00a\x00"))
	if err != nil {
		t.Fatal(err)
	}
	if e.Path != "/…/a/b" {
		t.Fatalf("got %q", e.Path)
	}
}

func TestDecodeShortRecord(t *testing.T) {
	if _, err := Decode([]byte{1, 2, 3}); err == nil {
		t.Fatal("expected an error")
	}
}
