package volumes

import (
	"slices"
	"strings"
	"testing"
)

func TestMdstat(t *testing.T) {
	got := ParseMdstat(strings.NewReader(`Personalities : [raid1]
md2 : active raid1 nvme1n1p1[1] nvme0n1p1[0]
      1000 blocks super 1.2 [2/2] [UU]

md1 : active (auto-read-only) raid1 sdb3[1](F) sda3[0]
      2000 blocks super 1.2 [2/1] [U_]

unused devices: <none>
`))
	if len(got) != 2 || !slices.Equal(got[0].Members, []string{"nvme0n1", "nvme1n1"}) || got[0].Active != 2 {
		t.Fatalf("%+v", got)
	}
	if got[1].Level != "raid1" || got[1].Total != 2 || got[1].Active != 1 || !slices.Equal(got[1].Members, []string{"sda", "sdb"}) {
		t.Fatalf("%+v", got[1])
	}
}
