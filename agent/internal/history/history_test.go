package history

import (
	"testing"
	"time"
)

func TestSumsAndReturns(t *testing.T) {
	b := New()
	at := time.Unix(600, 0)
	b.Watching(at)
	b.Watching(at.Add(time.Second))
	if m := b.Take(10).Minutes; len(m) != 1 || m[0] != 600 {
		t.Fatal(m)
	}
	b.Active("sda", at, "a", 10)
	b.Active("sda", at.Add(30*time.Second), "a", 5)
	b.Woke(Wake{Disk: "sda", At: 600})
	batch := b.Take(10)
	if len(batch.Activity) != 1 || batch.Activity[0].Bytes != 15 || batch.Activity[0].Requests != 2 || len(batch.Wakes) != 1 {
		t.Fatalf("%+v", batch)
	}
	if again := b.Take(10); len(again.Activity)+len(again.Wakes) != 0 {
		t.Fatal("not removed")
	}
	b.Active("sda", at, "a", 1)
	b.Return(batch)
	if got := b.Take(10); got.Activity[0].Bytes != 16 || len(got.Wakes) != 1 {
		t.Fatalf("%+v", got)
	}
}
