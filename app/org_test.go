package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// The company build (P0): a firm's org.json in the data folder, its notice read before the record starts, the
// check-in's pictures off on a new computer, Tasks only with the firm's CRM, and a filed block's numbers in the record.

func writeFile(t *testing.T, path, text string) {
	t.Helper()
	os.MkdirAll(filepath.Dir(path), 0o700)
	if err := os.WriteFile(path, []byte(text), 0o600); err != nil {
		t.Fatal(err)
	}
}

func firmDir(t *testing.T, crm string) string {
	t.Helper()
	dir := t.TempDir()
	writeFile(t, filepath.Join(dir, "org.json"), `{"v":1,"name":"Näide OÜ","contact":"info@naide.ee","notice":2,"crm":"`+crm+`"}`)
	return dir
}

func TestTheRecordWaitsForTheFirmsNoticeToBeRead(t *testing.T) {
	ta := newTestApp(t, firmDir(t, ""))
	s := ta.state(t)
	if s.Team == nil || s.Team.Name != "Näide OÜ" || s.Team.Acked || !strings.Contains(s.Team.ET, "Teie") || !strings.Contains(s.Team.EN, "Näide OÜ") {
		t.Fatalf("the firm: %+v", s.Team)
	}
	if w := ta.call("POST", "/api/record/state", `{"on":true}`, nil); w.Code != 409 || !strings.Contains(w.Body.String(), "notice") {
		t.Fatalf("record before the notice: %d %s", w.Code, w.Body)
	}
	if w := ta.call("POST", "/api/team/ack", `{"notice":1}`, nil); w.Code != 400 {
		t.Errorf("another version read: %d", w.Code)
	}
	if w := ta.call("POST", "/api/team/ack", `{"notice":2}`, nil); w.Code != 200 {
		t.Fatalf("read: %d %s", w.Code, w.Body)
	}
	if !ta.state(t).Team.Acked {
		t.Error("not read after reading")
	}
	if w := ta.call("POST", "/api/record/state", `{"on":true}`, nil); w.Code != 200 {
		t.Errorf("record after the notice: %d %s", w.Code, w.Body)
	}
	// A computer for nobody's firm has no notice to read, and its record starts at once.
	plain := newTestApp(t, t.TempDir())
	if plain.state(t).Team != nil {
		t.Error("a firm on a plain computer")
	}
	if w := plain.call("POST", "/api/team/ack", `{"notice":1}`, nil); w.Code != 404 {
		t.Errorf("read on a plain computer: %d", w.Code)
	}
	if w := plain.call("POST", "/api/record/state", `{"on":true}`, nil); w.Code != 200 {
		t.Errorf("record on a plain computer: %d", w.Code)
	}
}

func TestARecordRunningBeforeAnyNoticeWasReadStops(t *testing.T) {
	dir := t.TempDir()
	first := newTestApp(t, dir)
	first.call("POST", "/api/record/state", `{"on":true}`, nil)
	writeFile(t, filepath.Join(dir, "org.json"), `{"v":1,"name":"Näide OÜ","contact":"info@naide.ee","notice":1,"crm":""}`)
	again := newTestApp(t, dir)
	if again.state(t).Record.On {
		t.Error("the record runs with no notice read")
	}
	// Once one notice was read, a newer one is shown and the record goes on meanwhile.
	again.call("POST", "/api/team/ack", `{"notice":1}`, nil)
	again.call("POST", "/api/record/state", `{"on":true}`, nil)
	writeFile(t, filepath.Join(dir, "org.json"), `{"v":1,"name":"Näide OÜ","contact":"info@naide.ee","notice":2,"crm":""}`)
	third := newTestApp(t, dir)
	if s := third.state(t); !s.Record.On || s.Team.Acked {
		t.Errorf("a newer notice: record %v, read %v", s.Record.On, s.Team.Acked)
	}
}

func TestTasksAreThereOnlyWithTheFirmsCRM(t *testing.T) {
	none := newTestApp(t, firmDir(t, ""))
	if w := none.call("GET", "/api/tasks", "", nil); w.Code != 404 || strings.Contains(w.Body.String(), "nordspike") {
		t.Errorf("tasks without a CRM: %d %s", w.Code, w.Body)
	}
	if w := none.call("POST", "/api/task", `{}`, nil); w.Code != 404 {
		t.Errorf("a task without a CRM: %d", w.Code)
	}
	if none.state(t).Team.Tasks {
		t.Error("Tasks shown without a CRM")
	}
	theirs := newTestApp(t, firmDir(t, "https://crm.naide.ee"))
	if theirs.crm == nil || theirs.crm.home != "https://crm.naide.ee" || !theirs.state(t).Team.Tasks {
		t.Errorf("the firm's CRM: %+v", theirs.crm)
	}
	if plain := newTestApp(t, t.TempDir()); plain.crm == nil || plain.crm.home != crmHome {
		t.Error("a plain computer lost its CRM")
	}
}

func TestPicturesStartOffOnANewComputerAndOnAnOldOneStayAsTheyWereToldOnce(t *testing.T) {
	fresh := newTestApp(t, t.TempDir())
	if s := fresh.check.set; s.Shots || s.Every != 30 || fresh.state(t).ShotsKept {
		t.Errorf("a new computer: %+v", s)
	}
	if s := newTestApp(t, firmDir(t, "")).check.set; s.Shots || s.Every != 60 {
		t.Errorf("a firm's new computer: %+v", s)
	}
	old := t.TempDir()
	writeFile(t, filepath.Join(old, "who.json"), `{"name":"Alex","at":1}`)
	ta := newTestApp(t, old)
	if s := ta.check.set; !s.Shots || s.Every != 30 || !ta.state(t).ShotsKept {
		t.Fatalf("an old computer: %+v", s)
	}
	if w := ta.call("POST", "/api/checkin", `{"told":true}`, nil); w.Code != 200 || ta.state(t).ShotsKept {
		t.Fatalf("told: %d %s", w.Code, w.Body)
	}
	again := newTestApp(t, old)
	if !again.check.set.Shots || again.state(t).ShotsKept {
		t.Errorf("after a restart: %+v", again.check.set)
	}
}

func blocksState(goal string, blocks ...[2]int64) string {
	var bs []map[string]any
	for _, b := range blocks {
		bs = append(bs, map[string]any{"day": day, "started": b[0], "min": int((b[1] - b[0]) / 60_000), "steps": 3, "breaks": 1,
			"end": "clear and quiet", "goal": goal, "ended": b[1], "ritual": true})
	}
	s, _ := json.Marshal(map[string]any{"state": map[string]any{"v": 1, "lines": []any{}, "blocks": bs}})
	return string(s)
}

func recordLines(t *testing.T, dir, d string) []line {
	t.Helper()
	b, _ := os.ReadFile(filepath.Join(dir, "record", d+".jsonl"))
	return parseLines(b)
}

func TestAFiledBlockIsALineOfNumbersInEachDayItTouched(t *testing.T) {
	ta := newTestApp(t, t.TempDir())
	ta.now = clock("2026-12-07", "22:00:00")
	ta.call("POST", "/api/record/state", `{"on":true}`, nil)
	ta.Tick()
	// The first state after this build holds a block from before: the past, not filed.
	older := [2]int64{ms("2026-12-07", "20:00:00"), ms("2026-12-07", "21:00:00")}
	if w := ta.call("POST", "/api/state", blocksState("secret plan", older), nil); w.Code != 200 {
		t.Fatalf("state: %d", w.Code)
	}
	ta.now = clock(day, "08:00:00")
	ta.Tick()
	before, _ := ta.rec.Days("2026-12-07", day, ta.now)
	over := [2]int64{ms("2026-12-07", "23:30:00"), ms(day, "00:45:00")}
	ta.call("POST", "/api/state", blocksState("secret plan", older, over), nil)
	// Sent again, it is not filed twice.
	ta.call("POST", "/api/state", blocksState("secret plan", older, over), nil)
	var got []line
	for _, d := range []string{"2026-12-07", day} {
		for _, l := range recordLines(t, ta.dir, d) {
			if l.K == "block" {
				got = append(got, l)
			}
		}
	}
	if len(got) != 2 {
		t.Fatalf("block lines: %+v", got)
	}
	if got[0].T != over[0] || got[0].To != ms(day, "00:00:00") || got[1].T != ms(day, "00:00:00") || got[1].To != over[1] {
		t.Errorf("split at midnight: %+v", got)
	}
	for _, l := range got {
		if l.Since != over[0] || l.Min != 75 || l.Steps != 3 || l.Breaks != 1 || !l.Ritual {
			t.Errorf("the numbers: %+v", l)
		}
	}
	for _, d := range []string{"2026-12-07", day} {
		raw, _ := os.ReadFile(filepath.Join(ta.dir, "record", d+".jsonl"))
		if strings.Contains(string(raw), "secret") || strings.Contains(string(raw), "clear and quiet") {
			t.Errorf("words in the record of %s", d)
		}
	}
	// The day reads as it did: a block line is no sign of life and no state.
	after, _ := ta.rec.Days("2026-12-07", day, ta.now)
	for i := range after {
		if after[i].Strip != before[i].Strip {
			t.Errorf("%s reads differently", after[i].Day)
		}
	}
}

func TestABlockIsNotWrittenIntoADayTheRecordDoesNotHoldOrWhileItIsOff(t *testing.T) {
	ta := newTestApp(t, t.TempDir())
	ta.call("POST", "/api/record/state", `{"on":true}`, nil)
	ta.Tick()
	ta.call("POST", "/api/state", blocksState("x"), nil)
	// A day deleted by its person (6 Dec has no file) stays deleted.
	gone := [2]int64{ms("2026-12-06", "10:00:00"), ms("2026-12-06", "11:00:00")}
	ta.call("POST", "/api/state", blocksState("x", gone), nil)
	if _, err := os.Stat(filepath.Join(ta.dir, "record", "2026-12-06.jsonl")); err == nil {
		t.Error("a deleted day was written again")
	}
	ta.call("POST", "/api/record/state", `{"on":false}`, nil)
	off := [2]int64{ms(day, "09:00:00"), ms(day, "09:30:00")}
	ta.call("POST", "/api/state", blocksState("x", gone, off), nil)
	for _, l := range recordLines(t, ta.dir, day) {
		if l.K == "block" {
			t.Errorf("written while the record is off: %+v", l)
		}
	}
}
