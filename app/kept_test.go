package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// kept asks the program for its copy of the panel's state, as the panel does.
func (ta *testApp) kept(t *testing.T) string {
	t.Helper()
	w := ta.call("GET", "/api/state", "", nil)
	if w.Code != 200 {
		t.Fatalf("GET /api/state = %d: %s", w.Code, w.Body)
	}
	var out struct {
		State json.RawMessage `json:"state"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil {
		t.Fatalf("the answer %q: %v", w.Body, err)
	}
	var flat any
	json.Unmarshal(out.State, &flat)
	b, _ := json.Marshal(flat)
	return string(b)
}

// The panel's lines live in the browser that shows it. The program keeps the newest copy it was sent, in its own
// folder, so a window that holds nothing can take it up, and gives it back as it was, also after a restart.
func TestThePanelsStateIsKeptAndGivenBack(t *testing.T) {
	dir := t.TempDir()
	ta := newTestApp(t, dir)
	if got := ta.kept(t); got != "null" {
		t.Fatalf("before anything was sent: %s", got)
	}
	first := `{"lines":[{"id":"a","text":"Write the offer"}],"v":1}`
	if w := ta.call("POST", "/api/state", `{"state":`+first+`}`, nil); w.Code != 200 {
		t.Fatalf("POST /api/state = %d: %s", w.Code, w.Body)
	}
	if got := ta.kept(t); got != first {
		t.Errorf("kept = %s", got)
	}
	info, err := os.Stat(filepath.Join(dir, "state.json"))
	if err != nil || info.Mode().Perm() != 0o600 {
		t.Errorf("the file: %v, %v", info, err)
	}
	// A newer copy takes the place of the one before, an emptied one too.
	second := `{"lines":[],"v":1}`
	ta.call("POST", "/api/state", `{"state":`+second+`}`, nil)
	if got := ta.kept(t); got != second {
		t.Errorf("after the second: %s", got)
	}
	if got := newTestApp(t, dir).kept(t); got != second {
		t.Errorf("after a restart: %s", got)
	}
	if rest, _ := filepath.Glob(filepath.Join(dir, "state.json.*")); len(rest) != 0 {
		t.Errorf("left beside the file: %v", rest)
	}
}

// Only one object is a state. Anything else is refused, and what was kept before stays.
func TestOnlyAStateIsKept(t *testing.T) {
	dir := t.TempDir()
	ta := newTestApp(t, dir)
	good := `{"v":1}`
	ta.call("POST", "/api/state", `{"state":`+good+`}`, nil)
	big := `{"state":{"v":1,"pad":"` + strings.Repeat("x", 1<<20) + `"}}`
	for _, body := range []string{``, `{}`, `{"state":null}`, `{"state":[1,2]}`, `{"state":"text"}`, `{"state":7}`, `not json`, big} {
		if w := ta.call("POST", "/api/state", body, nil); w.Code != 400 {
			t.Errorf("POST %.40q = %d", body, w.Code)
		}
	}
	if got := ta.kept(t); got != good {
		t.Errorf("kept = %s", got)
	}
	if w := ta.call("DELETE", "/api/state", "", nil); w.Code != 405 {
		t.Errorf("DELETE = %d", w.Code)
	}
	if w := ta.call("GET", "/api/state", "", map[string]string{"Origin": "https://example.com"}); w.Code != 403 {
		t.Errorf("a page elsewhere = %d", w.Code)
	}
}

// A copy that cannot be read is given as none. It is left where it is: the next one sent takes its place.
func TestAKeptCopyThatIsDamagedIsGivenAsNone(t *testing.T) {
	dir := t.TempDir()
	ta := newTestApp(t, dir)
	for _, text := range []string{`{"v":1,"lines":[`, ``, `[1,2]`, `"text"`} {
		os.WriteFile(filepath.Join(dir, "state.json"), []byte(text), 0o600)
		if got := ta.kept(t); got != "null" {
			t.Errorf("%q was given as %s", text, got)
		}
	}
}
