package main

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"os"
	"path/filepath"
	"strconv"
	"testing"
)

func TestTheExtensionIsCarriedAndItsKeyGivesItsId(t *testing.T) {
	dir := t.TempDir()
	for i := 0; i < 2; i++ { // a second start writes over the first
		if err := writeExtension(dir); err != nil {
			t.Fatal(err)
		}
	}
	b, err := os.ReadFile(filepath.Join(dir, "extension", "manifest.json"))
	if err != nil {
		t.Fatal(err)
	}
	var m struct {
		Key         string   `json:"key"`
		Reach       []string `json:"host_permissions"`
		Permissions []string `json:"permissions"`
	}
	if err := json.Unmarshal(b, &m); err != nil {
		t.Fatal(err)
	}
	der, err := base64.StdEncoding.DecodeString(m.Key)
	if err != nil {
		t.Fatal(err)
	}
	sum := sha256.Sum256(der)
	id := ""
	for _, c := range hex.EncodeToString(sum[:16]) {
		v, _ := strconv.ParseInt(string(c), 16, 8)
		id += string(rune('a' + v))
	}
	if id != ExtID {
		t.Errorf("the manifest's key gives the id %s, and the program lets in %s", id, ExtID)
	}
	if len(m.Reach) != 1 || m.Reach[0] != "http://127.0.0.1:47800/*" {
		t.Errorf("the extension may reach %v", m.Reach)
	}
	if len(m.Permissions) != 2 {
		t.Errorf("the extension asks for %v", m.Permissions)
	}
	for _, f := range []string{"background.js", "panel.js"} {
		if info, err := os.Stat(filepath.Join(dir, "extension", f)); err != nil || info.Size() == 0 {
			t.Errorf("%s was not written", f)
		}
	}
}
