package link

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// Pair exchanges a short-lived code from the dashboard for a token of this
// machine's own, and keeps the token in tokenFile.
func Pair(ctx context.Context, server, code, name, kind, tokenFile string) error {
	payload, err := json.Marshal(map[string]string{"code": strings.TrimSpace(code), "name": name, "kind": kind})
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, "POST", strings.TrimSuffix(server, "/")+"/api/agent/pair", bytes.NewReader(payload))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	var answer struct{ Token string }
	if res.StatusCode != http.StatusOK {
		return errors.New("Lamplight did not accept the code; codes work once and for ten minutes")
	}
	if err := json.NewDecoder(res.Body).Decode(&answer); err != nil || answer.Token == "" {
		return fmt.Errorf("no token in the answer: %v", err)
	}
	if err := os.MkdirAll(filepath.Dir(tokenFile), 0o700); err != nil {
		return err
	}
	return os.WriteFile(tokenFile, []byte(answer.Token+"\n"), 0o600)
}
