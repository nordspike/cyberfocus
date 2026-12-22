package main

import (
	"encoding/base64"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

type notesOut struct {
	Notes  []Entry `json:"notes"`
	Unread int     `json:"unread"`
}

func (ta *testApp) notes(t *testing.T) notesOut {
	t.Helper()
	w := ta.call("GET", "/api/notes", "", nil)
	if w.Code != 200 {
		t.Fatalf("GET /api/notes = %d: %s", w.Code, w.Body)
	}
	var out notesOut
	if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	return out
}

// write sends one note and gives it back as the program kept it.
func (ta *testApp) write(t *testing.T, id, text string) Entry {
	t.Helper()
	b, _ := json.Marshal(map[string]string{"id": id, "text": text})
	w := ta.call("POST", "/api/notes", string(b), nil)
	if w.Code != 200 {
		t.Fatalf("POST /api/notes = %d: %s", w.Code, w.Body)
	}
	var out struct {
		Note Entry `json:"note"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	return out.Note
}

func TestANoteIsWrittenChangedAndKeptAcrossARestart(t *testing.T) {
	dir := t.TempDir()
	ta := newTestApp(t, dir)
	if got := ta.notes(t); len(got.Notes) != 0 || got.Unread != 0 {
		t.Fatalf("at first = %+v", got)
	}
	first := ta.write(t, "", "Offer first, price last\r\nsilence after the price")
	if !noteID(first.ID) || first.Text != "Offer first, price last\nsilence after the price" || first.Made != ta.now.UnixMilli() || first.Changed != first.Made {
		t.Fatalf("a new note = %+v", first)
	}
	ta.now = ta.now.Add(time.Minute)
	second := ta.write(t, "", "Second")
	if second.ID == first.ID {
		t.Fatal("two notes share a name")
	}
	ta.now = ta.now.Add(time.Minute)
	changed := ta.write(t, first.ID, "Offer first, price last\nthen silence")
	if changed.ID != first.ID || changed.Made != first.Made || changed.Changed != ta.now.UnixMilli() || changed.Text != "Offer first, price last\nthen silence" {
		t.Errorf("after a change = %+v", changed)
	}
	// The one changed last comes first, and a restart finds both.
	for name, got := range map[string]notesOut{"now": ta.notes(t), "after a restart": newTestApp(t, dir).notes(t)} {
		if len(got.Notes) != 2 || got.Notes[0].ID != first.ID || got.Notes[0].Text != changed.Text || got.Notes[1].ID != second.ID {
			t.Errorf("%s = %+v", name, got.Notes)
		}
	}
	// Each note is a file of its own, readable by its owner only.
	info, err := os.Stat(filepath.Join(dir, "notes", first.ID+".json"))
	if err != nil || (info.Mode().Perm() != 0o600 && os.PathSeparator == '/') {
		t.Errorf("the note's file: %v, %v", info, err)
	}
}

func TestANoteThatIsNotThereIsNotMadeByAChange(t *testing.T) {
	ta := newTestApp(t, t.TempDir())
	for name, c := range map[string]struct {
		body string
		want int
	}{
		"a name nothing was kept under":          {`{"id":"abc123def","text":"x"}`, 404},
		"a name that is a path":                  {`{"id":"../who","text":"x"}`, 400},
		"a name with capitals":                   {`{"id":"ABC123DEF","text":"x"}`, 400},
		"a body that cannot be read":             {`not json`, 400},
		"more than a note holds":                 {`{"text":"` + strings.Repeat("a", noteMax+1) + `"}`, 413},
		"far more than a note holds":             {`{"text":"` + strings.Repeat("a", 5*noteMax) + `"}`, 413},
		"more than any note's body":              {`{"text":"` + strings.Repeat("a", 7*noteMax) + `"}`, 413},
		"one letter too many, in two bytes each": {`{"text":"` + strings.Repeat("õ", noteMax+1) + `"}`, 413},
	} {
		if w := ta.call("POST", "/api/notes", c.body, nil); w.Code != c.want {
			t.Errorf("%s = %d, want %d: %.120s", name, w.Code, c.want, w.Body)
		}
	}
	if got := ta.notes(t); len(got.Notes) != 0 {
		t.Errorf("something was kept: %+v", got.Notes)
	}
}

func TestANoteIsMeasuredInLettersNotBytes(t *testing.T) {
	for name, letter := range map[string]string{"two bytes a letter": "õ", "four bytes a letter": "😀"} {
		ta := newTestApp(t, t.TempDir())
		full := strings.Repeat(letter, noteMax)
		if w := ta.call("POST", "/api/notes", `{"text":"`+full+`"}`, nil); w.Code != 200 {
			t.Errorf("%s: a note of %d letters = %d: %.120s", name, noteMax, w.Code, w.Body)
		}
		if got := ta.notes(t); len(got.Notes) != 1 || got.Notes[0].Text != full {
			t.Errorf("%s: kept %d notes", name, len(got.Notes))
		}
	}
}

func TestADeletedNoteIsSetAsideAndComesBack(t *testing.T) {
	dir := t.TempDir()
	ta := newTestApp(t, dir)
	n := ta.write(t, "", "Keep me")
	if w := ta.call("POST", "/api/notes/delete", `{"id":"`+n.ID+`"}`, nil); w.Code != 200 {
		t.Fatalf("delete = %d: %s", w.Code, w.Body)
	}
	if got := ta.notes(t); len(got.Notes) != 0 {
		t.Errorf("still listed: %+v", got.Notes)
	}
	// Nothing is thrown away: the file lies in a folder of its own.
	if _, err := os.Stat(filepath.Join(dir, "notes", "deleted", n.ID+".json")); err != nil {
		t.Errorf("the deleted note's file: %v", err)
	}
	if w := ta.call("POST", "/api/notes", `{"id":"`+n.ID+`","text":"late"}`, nil); w.Code != 404 {
		t.Errorf("a change to a deleted note = %d", w.Code)
	}
	if w := ta.call("POST", "/api/notes/restore", `{"id":"`+n.ID+`"}`, nil); w.Code != 200 || !strings.Contains(w.Body.String(), `"Keep me"`) {
		t.Fatalf("restore = %d: %s", w.Code, w.Body)
	}
	if got := ta.notes(t); len(got.Notes) != 1 || got.Notes[0].Text != "Keep me" {
		t.Errorf("after it came back: %+v", got.Notes)
	}
	for _, path := range []string{"/api/notes/delete", "/api/notes/restore"} {
		if w := ta.call("POST", path, `{"id":"abc123def"}`, nil); w.Code != 404 {
			t.Errorf("%s of a note that is not there = %d", path, w.Code)
		}
		if w := ta.call("POST", path, `{"id":"../../rule"}`, nil); w.Code != 400 {
			t.Errorf("%s of a path = %d", path, w.Code)
		}
	}
}

func TestADamagedNoteFileIsLeftAloneAndCounted(t *testing.T) {
	dir := t.TempDir()
	ta := newTestApp(t, dir)
	ta.write(t, "", "Good")
	bad := filepath.Join(dir, "notes", "abc123def.json")
	if err := os.WriteFile(bad, []byte("{half"), 0o600); err != nil {
		t.Fatal(err)
	}
	if got := ta.notes(t); len(got.Notes) != 1 || got.Unread != 1 {
		t.Errorf("= %d notes, %d unread", len(got.Notes), got.Unread)
	}
	if b, err := os.ReadFile(bad); err != nil || string(b) != "{half" {
		t.Errorf("the damaged file was touched: %q, %v", b, err)
	}
}

const pngHead = "\x89PNG\r\n\x1a\n"

func (ta *testApp) pic(data string) (int, string) {
	b, _ := json.Marshal(map[string]string{"data": base64.StdEncoding.EncodeToString([]byte(data))})
	w := ta.call("POST", "/api/notes/pic", string(b), nil)
	var out struct {
		Name string `json:"name"`
	}
	json.Unmarshal(w.Body.Bytes(), &out)
	return w.Code, out.Name
}

func TestAPictureIsKeptOnlyWhenItIsOne(t *testing.T) {
	dir := t.TempDir()
	ta := newTestApp(t, dir)
	png := pngHead + "the rest of a picture"
	code, name := ta.pic(png)
	if code != 200 || !picName(name) || !strings.HasSuffix(name, ".png") {
		t.Fatalf("a PNG = %d, %q", code, name)
	}
	// The same picture pasted twice is one file.
	if code, again := ta.pic(png); code != 200 || again != name {
		t.Errorf("the same picture again = %d, %q", code, again)
	}
	if list, _ := os.ReadDir(filepath.Join(dir, "notes", "pics")); len(list) != 1 {
		t.Errorf("%d files for one picture", len(list))
	}
	w := ta.call("GET", "/api/notes/pic?name="+name, "", nil)
	var got struct{ Type, Data string }
	json.Unmarshal(w.Body.Bytes(), &got)
	if back, _ := base64.StdEncoding.DecodeString(got.Data); w.Code != 200 || got.Type != "image/png" || string(back) != png {
		t.Errorf("read back = %d, %q, %d bytes", w.Code, got.Type, len(back))
	}
	for kind, c := range map[string]struct{ data, ext string }{
		"a JPEG": {"\xff\xd8\xff\xe0\x00\x10JFIF and more", ".jpg"},
		"a GIF":  {"GIF89a and more", ".gif"},
		"a WebP": {"RIFF\x24\x00\x00\x00WEBPVP8 and more", ".webp"},
	} {
		if code, name := ta.pic(c.data); code != 200 || !strings.HasSuffix(name, c.ext) {
			t.Errorf("%s = %d, %q", kind, code, name)
		}
	}
	for kind, c := range map[string]struct {
		data string
		want int
	}{
		"a text":            {"just words", 415},
		"a drawing in text": {`<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>`, 415},
		"a program":         {"MZ\x90\x00\x03", 415},
		"nothing":           {"", 415},
		"too much":          {pngHead + strings.Repeat("a", picMax), 413},
	} {
		if code, name := ta.pic(c.data); code != c.want || name != "" {
			t.Errorf("%s = %d, %q, want %d", kind, code, name, c.want)
		}
	}
	if w := ta.call("POST", "/api/notes/pic", `{"data":"not base64 !"}`, nil); w.Code != 400 {
		t.Errorf("a picture that cannot be read = %d", w.Code)
	}
	for kind, c := range map[string]struct {
		name string
		want int
	}{
		"a path":                 {"../who.json", 400},
		"a name of another kind": {"abc.png", 400},
		"a picture never kept":   {strings.Repeat("0", 32) + ".png", 404},
	} {
		if w := ta.call("GET", "/api/notes/pic?name="+c.name, "", nil); w.Code != c.want {
			t.Errorf("asking for %s = %d, want %d", kind, w.Code, c.want)
		}
	}
}

// What he writes for himself is no part of what is recorded about him.
func TestNotesAreNoPartOfTheRecord(t *testing.T) {
	dir := t.TempDir()
	ta := newTestApp(t, dir)
	if w := ta.call("POST", "/api/record/state", `{"on":true}`, nil); w.Code != 200 {
		t.Fatalf("= %d: %s", w.Code, w.Body)
	}
	ta.write(t, "", "a thought of my own")
	ta.Tick()
	list, _ := filepath.Glob(filepath.Join(dir, "record", "*"))
	for _, file := range list {
		if b, _ := os.ReadFile(file); strings.Contains(string(b), "a thought of my own") {
			t.Errorf("%s holds the note's text", filepath.Base(file))
		}
	}
	if w := ta.call("GET", "/api/system", "", nil); strings.Contains(w.Body.String(), "a thought of my own") {
		t.Error("the overview holds the note's text")
	}
}
