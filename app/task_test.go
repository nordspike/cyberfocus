package main

import (
	"encoding/json"
	"strings"
	"testing"
	"time"
)

const (
	alexsTask  = "11111111-2222-3333-4444-555555555555"
	dantesTask = "99999999-2222-3333-4444-555555555555"
	stepsBody  = "## Goal\nSet it up.\n\n## Step 1\n1. Open Deep Focus.\n2. Press 7.\n- A loose point\n- [ ] One with a box\n\nGood when: it runs."
)

// taskApp is the program with a CRM that holds one task of Alex's and one of Sam's, the key kept and Alex picked.
func taskApp(t *testing.T) (*testApp, *crmStub) {
	t.Helper()
	s := newCRMStub(t)
	s.one = map[string]*stubTask{
		alexsTask:  {Title: "Set up Deep Focus", Due: "2026-12-17T09:00:00.000Z", Status: "TODO", Who: "m-karl", Body: stepsBody},
		dantesTask: {Title: "Alex's contract", Status: "TODO", Who: "m-dan", Body: "1. Draft it."},
	}
	ta := crmApp(t, t.TempDir(), s)
	ta.tasks(t, "POST", `{"key":"`+goodKey+`"}`)
	ta.tasks(t, "POST", `{"who":"m-karl"}`)
	return ta, s
}

// task asks for one task the way the panel does: the status, the task read, and the sentence when it was refused.
func (ta *testApp) task(t *testing.T, body string) (int, taskOut, string) {
	t.Helper()
	w := ta.call("POST", "/api/task", body, nil)
	var out taskOut
	var no struct {
		Error string `json:"error"`
	}
	json.Unmarshal(w.Body.Bytes(), &out)
	json.Unmarshal(w.Body.Bytes(), &no)
	return w.Code, out, no.Error
}

func TestATaskIsOpenedWithItsText(t *testing.T) {
	ta, s := taskApp(t)
	code, out, _ := ta.task(t, `{"id":"`+alexsTask+`"}`)
	if code != 200 || out.ID != alexsTask || out.Title != "Set up Deep Focus" || out.Body != stepsBody || out.Done || !out.Mine {
		t.Fatalf("%d %+v", code, out)
	}
	if want := time.Date(2026, 12, 17, 9, 0, 0, 0, time.UTC).UnixMilli(); out.Due != want {
		t.Errorf("due = %d, want %d", out.Due, want)
	}
	// Another person's task can be read, and is not his.
	if code, out, _ = ta.task(t, `{"id":"`+dantesTask+`"}`); code != 200 || out.Mine || out.Body != "1. Draft it." {
		t.Errorf("another's task: %d %+v", code, out)
	}
	if len(s.changes) != 0 {
		t.Errorf("opening changed the CRM: %v", s.changes)
	}
}

func TestAStepIsTickedInTheTasksOwnText(t *testing.T) {
	ta, s := taskApp(t)
	lines := strings.Split(stepsBody, "\n")
	// A numbered step, a loose point, and one that had a box already.
	for _, n := range []int{4, 6, 7} {
		was, _ := json.Marshal(lines[n])
		code, out, said := ta.task(t, `{"id":"`+alexsTask+`","tick":{"line":`+itoa(n)+`,"was":`+string(was)+`,"on":true}}`)
		if code != 200 {
			t.Fatalf("line %d: %d %s", n, code, said)
		}
		lines = strings.Split(out.Body, "\n")
	}
	want := "## Goal\nSet it up.\n\n## Step 1\n1. [x] Open Deep Focus.\n2. Press 7.\n- [x] A loose point\n- [x] One with a box\n\nGood when: it runs."
	if s.one[alexsTask].Body != want {
		t.Errorf("the CRM holds:\n%s", s.one[alexsTask].Body)
	}
	// And off again: the box stays, empty.
	was, _ := json.Marshal(lines[4])
	if code, _, said := ta.task(t, `{"id":"`+alexsTask+`","tick":{"line":4,"was":`+string(was)+`,"on":false}}`); code != 200 {
		t.Fatalf("off: %d %s", code, said)
	}
	if got := strings.Split(s.one[alexsTask].Body, "\n")[4]; got != "1. [ ] Open Deep Focus." {
		t.Errorf("unticked line = %q", got)
	}
	// Only the text was sent, never the status.
	for _, c := range s.changes {
		if strings.Contains(c, `"status"`) {
			t.Errorf("a tick of a step sent a status: %s", c)
		}
	}
}

func TestATickOnTextThatChangedMeanwhileChangesNothing(t *testing.T) {
	ta, s := taskApp(t)
	// Somebody rewrote the task in the CRM after the panel read it.
	s.one[alexsTask].Body = "1. Something else now.\n2. Press 7."
	code, _, said := ta.task(t, `{"id":"`+alexsTask+`","tick":{"line":4,"was":"1. Open Deep Focus.","on":true}}`)
	if code != 409 || !strings.Contains(said, "changed in the CRM") || len(s.changes) != 0 {
		t.Errorf("%d %q, changes %v", code, said, s.changes)
	}
	// A line that is no step is not ticked either.
	s.one[alexsTask].Body = stepsBody
	if code, _, _ = ta.task(t, `{"id":"`+alexsTask+`","tick":{"line":1,"was":"Set it up.","on":true}}`); code != 409 || len(s.changes) != 0 {
		t.Errorf("a line that is no step: %d, changes %v", code, s.changes)
	}
}

func TestOnlyHisOwnTaskIsChanged(t *testing.T) {
	ta, s := taskApp(t)
	for _, body := range []string{
		`{"id":"` + dantesTask + `","tick":{"line":0,"was":"1. Draft it.","on":true}}`,
		`{"id":"` + dantesTask + `","done":true}`,
		`{"id":"` + dantesTask + `","note":"Mine now"}`,
	} {
		if code, _, said := ta.task(t, body); code != 403 || !strings.Contains(said, "not yours") {
			t.Errorf("%s = %d %q", body, code, said)
		}
	}
	// With everyone's tasks in view nobody is "he": nothing is changed until he picks his name.
	ta.tasks(t, "POST", `{"who":"all"}`)
	if code, _, said := ta.task(t, `{"id":"`+alexsTask+`","done":true}`); code != 403 || !strings.Contains(said, "your own name") {
		t.Errorf("with everyone in view: %d %q", code, said)
	}
	if len(s.changes) != 0 {
		t.Errorf("the CRM was changed: %v", s.changes)
	}
}

func TestATaskIsTickedDoneAndOpenedAgain(t *testing.T) {
	ta, s := taskApp(t)
	code, out, said := ta.task(t, `{"id":"`+alexsTask+`","done":true}`)
	if code != 200 || !out.Done || s.one[alexsTask].Status != "DONE" || s.one[alexsTask].Body != stepsBody {
		t.Fatalf("%d %q %+v, the CRM has %+v", code, said, out, s.one[alexsTask])
	}
	if len(s.changes) != 1 || strings.Contains(s.changes[0], "bodyV2") {
		t.Errorf("sent: %v", s.changes)
	}
	// The list is asked anew at once, not a minute later.
	before := s.times("/rest/tasks")
	ta.tasks(t, "GET", "")
	if s.times("/rest/tasks") == before {
		t.Error("the list was not asked for again after the change")
	}
	if code, out, _ = ta.task(t, `{"id":"`+alexsTask+`","done":false}`); code != 200 || out.Done || s.one[alexsTask].Status != "TODO" {
		t.Errorf("open again: %d %+v", code, out)
	}
}

func TestANoteGoesOnTopUnderNotesWithItsTimeAndName(t *testing.T) {
	ta, s := taskApp(t)
	ta.call("POST", "/api/who", `{"name":"Alex-Andre"}`, nil)
	ta.now = time.Date(2026, 12, 16, 14, 20, 0, 0, time.Local)
	if code, _, said := ta.task(t, `{"id":"`+alexsTask+`","note":"  The token was in already.\n# not a heading  "}`); code != 200 {
		t.Fatalf("%d %s", code, said)
	}
	want := stepsBody + "\n\n## Notes\n\n**16 Dec 2026 14:20 · Alex-Andre**\n\nThe token was in already.\n\\# not a heading"
	if s.one[alexsTask].Body != want {
		t.Fatalf("the CRM holds:\n%q\nwant\n%q", s.one[alexsTask].Body, want)
	}
	ta.now = ta.now.Add(time.Hour)
	ta.task(t, `{"id":"`+alexsTask+`","note":"Second"}`)
	want = stepsBody + "\n\n## Notes\n\n**16 Dec 2026 15:20 · Alex-Andre**\n\nSecond\n\n**16 Dec 2026 14:20 · Alex-Andre**\n\nThe token was in already.\n\\# not a heading"
	if s.one[alexsTask].Body != want {
		t.Errorf("after the second:\n%q", s.one[alexsTask].Body)
	}
	// An empty note, and one too long, change nothing.
	n := len(s.changes)
	for _, text := range []string{"   ", strings.Repeat("a", 4001)} {
		b, _ := json.Marshal(text)
		if code, _, _ := ta.task(t, `{"id":"`+alexsTask+`","note":`+string(b)+`}`); code != 400 {
			t.Errorf("a note of %d letters = %d", len(text), code)
		}
	}
	if len(s.changes) != n {
		t.Error("a refused note reached the CRM")
	}
}

func TestATaskIsAskedForByAnIdOfTheCRMsKindOnly(t *testing.T) {
	ta, s := taskApp(t)
	asked := len(s.asked)
	for _, id := range []string{"", "t1", "../people", alexsTask + "?depth=2", strings.Repeat("a", 36)} {
		b, _ := json.Marshal(id)
		if code, _, _ := ta.task(t, `{"id":`+string(b)+`}`); code != 400 {
			t.Errorf("id %q = %d", id, code)
		}
	}
	if len(s.asked) != asked {
		t.Errorf("the CRM was asked: %v", s.asked[asked:])
	}
	if w := ta.call("GET", "/api/task", "", nil); w.Code != 405 {
		t.Errorf("GET = %d", w.Code)
	}
}

func TestWhatTheCRMRefusesOnAChangeIsSaid(t *testing.T) {
	ta, s := taskApp(t)
	s.noEdit = true
	code, _, said := ta.task(t, `{"id":"`+alexsTask+`","done":true}`)
	if code != 502 || !strings.Contains(said, crmRefused) || !strings.Contains(said, "Permission denied") {
		t.Errorf("%d %q", code, said)
	}
	// A task that is gone.
	if code, _, said = ta.task(t, `{"id":"12345678-2222-3333-4444-555555555555"}`); code != 502 || !strings.Contains(said, "404") {
		t.Errorf("a task that is gone: %d %q", code, said)
	}
	// Without a key nothing is asked.
	ta.tasks(t, "POST", `{"key":""}`)
	asked := len(s.asked)
	if code, _, _ = ta.task(t, `{"id":"`+alexsTask+`"}`); code != 409 || len(s.asked) != asked {
		t.Errorf("without a key: %d, asked %v", code, s.asked[asked:])
	}
}

// The CRM took the change and then did not answer the read after it. Saying "it failed" would have him send the
// same note again, and the CRM would hold it twice.
func TestAChangeTheCRMTookIsNotSaidToHaveFailed(t *testing.T) {
	ta, s := taskApp(t)
	s.deaf = true
	code, out, said := ta.task(t, `{"id":"`+alexsTask+`","note":"Once only"}`)
	if code != 200 || !strings.Contains(out.Body, "Once only") || out.Body != s.one[alexsTask].Body {
		t.Fatalf("note: %d %q, body %q", code, said, out.Body)
	}
	if code, out, _ = ta.task(t, `{"id":"`+alexsTask+`","done":true}`); code != 502 {
		// The read before the change fails now, so nothing is sent a second time.
		t.Errorf("a change with no read before it: %d %+v", code, out)
	}
	if len(s.changes) != 1 {
		t.Errorf("changes: %v", s.changes)
	}
}

func TestABoxWithNothingAfterItAndAStepAfterAHardSpaceAreTicked(t *testing.T) {
	for was, want := range map[string]string{
		"- [ ]":            "- [x] ",
		"- [x]":            "- [x] ",
		"1.\u00a0Call him": "1.\u00a0[x] Call him",
		`- \[ \] Escaped`:  "- [x] Escaped",
		"  * Deep":         "  * [x] Deep",
	} {
		w, wantS := was, want
		got, ok := ticked("Top\n"+w, taskTick{Line: 1, Was: w, On: true})
		if !ok || got != "Top\n"+wantS {
			t.Errorf("%q ticked = %q (%v), want %q", w, got, ok, wantS)
		}
	}
}

func itoa(n int) string { b, _ := json.Marshal(n); return string(b) }
