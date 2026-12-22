package main

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

const goodKey = "key-made-up-for-the-tests"

// crmStub stands in for the CRM: it answers the two lists the program asks for, to the right key only,
// and notes every request.
type crmStub struct {
	*httptest.Server
	mu      sync.Mutex
	asked   []string // each request as "path?query", the query decoded
	pages   []string // the pages of tasks, each the JSON list inside it
	members string   // the members as a JSON list; "" refuses them
	refuse  int      // when set, every request is answered with this status and `say`
	say     string
	raw     string               // when set, the answer to a request for the tasks, as it is
	noOpen  bool                 // a CRM that does not take the question for the open ones: 400 to a request with a filter
	one     map[string]*stubTask // the tasks that can be opened one by one, by id
	changes []string             // each change as "id body", the body as it was sent
	noEdit  bool                 // a key that may read and not change: 403 to a PATCH
	deaf    bool                 // a CRM that takes a change and then answers no more reads of a task
}

type stubTask struct {
	Title, Due, Status, Who, Body string
}

func (k *stubTask) json(id string) string {
	b, _ := json.Marshal(map[string]any{"id": id, "title": k.Title, "dueAt": k.Due, "status": k.Status, "assigneeId": k.Who,
		"bodyV2": map[string]any{"markdown": k.Body, "blocknote": "[]"}})
	return string(b)
}

func newCRMStub(t *testing.T) *crmStub {
	t.Helper()
	s := &crmStub{
		pages:   []string{`[{"id":"t1","title":"Call the roofer","dueAt":"2026-12-20T09:00:00.000Z","status":"TODO","assigneeId":"m-karl"}]`},
		members: `[{"id":"m-karl","name":{"firstName":"Alex","lastName":"Mets"}},{"id":"m-dan","name":{"firstName":"Sam","lastName":"T"}}]`,
	}
	s.Server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		s.mu.Lock()
		defer s.mu.Unlock()
		q, _ := url.QueryUnescape(r.URL.RawQuery)
		s.asked = append(s.asked, r.URL.Path+"?"+q)
		w.Header().Set("Content-Type", "application/json")
		switch {
		case r.Header.Get("Authorization") != "Bearer "+goodKey:
			w.WriteHeader(403)
			io.WriteString(w, `{"statusCode":403,"messages":["Token invalid."],"error":"FORBIDDEN_EXCEPTION"}`)
		case s.refuse != 0:
			w.WriteHeader(s.refuse)
			io.WriteString(w, s.say)
		case strings.HasPrefix(r.URL.Path, "/rest/tasks/"):
			id := strings.TrimPrefix(r.URL.Path, "/rest/tasks/")
			k := s.one[id]
			switch {
			case k == nil:
				w.WriteHeader(404)
				io.WriteString(w, `{"statusCode":404,"messages":["Record not found"]}`)
			case r.Method == http.MethodGet && s.deaf && len(s.changes) > 0:
				w.WriteHeader(500)
				io.WriteString(w, `{"statusCode":500,"messages":["Internal"]}`)
			case r.Method == http.MethodGet:
				fmt.Fprintf(w, `{"data":{"task":%s}}`, k.json(id))
			case r.Method == http.MethodPatch && s.noEdit:
				w.WriteHeader(403)
				io.WriteString(w, `{"statusCode":403,"messages":["Permission denied."]}`)
			case r.Method == http.MethodPatch:
				sent, _ := io.ReadAll(r.Body)
				s.changes = append(s.changes, id+" "+string(sent))
				var in struct {
					Status *string `json:"status"`
					Body   *struct {
						Markdown string `json:"markdown"`
					} `json:"bodyV2"`
				}
				json.Unmarshal(sent, &in)
				if in.Status != nil {
					k.Status = *in.Status
				}
				if in.Body != nil {
					k.Body = in.Body.Markdown
				}
				fmt.Fprintf(w, `{"data":{"updateTask":%s}}`, k.json(id))
			default:
				w.WriteHeader(405)
			}
		case r.URL.Path == "/rest/tasks" && s.raw != "":
			io.WriteString(w, s.raw)
		case r.URL.Path == "/rest/tasks" && s.noOpen && r.URL.Query().Get("filter") != "":
			w.WriteHeader(400)
			io.WriteString(w, `{"statusCode":400,"messages":["invalid input value for enum"],"error":"BadRequestException"}`)
		case r.URL.Path == "/rest/tasks":
			n, _ := strconv.Atoi(strings.TrimPrefix(r.URL.Query().Get("starting_after"), "c"))
			fmt.Fprintf(w, `{"data":{"tasks":%s},"pageInfo":{"hasNextPage":%t,"endCursor":"c%d"},"totalCount":9}`, s.pages[n], n+1 < len(s.pages), n+1)
		case r.URL.Path == "/rest/workspaceMembers" && s.members != "":
			fmt.Fprintf(w, `{"data":{"workspaceMembers":%s},"pageInfo":{"hasNextPage":false}}`, s.members)
		default:
			w.WriteHeader(403)
			io.WriteString(w, `{"statusCode":403,"messages":["Permission denied."]}`)
		}
	}))
	t.Cleanup(s.Close)
	return s
}

// times says how often one list was asked for.
func (s *crmStub) times(path string) int {
	s.mu.Lock()
	defer s.mu.Unlock()
	n := 0
	for _, a := range s.asked {
		if strings.HasPrefix(a, path+"?") {
			n++
		}
	}
	return n
}

// crmApp is the program with the stub for its CRM.
func crmApp(t *testing.T, dir string, s *crmStub) *testApp {
	t.Helper()
	ta := newTestApp(t, dir)
	ta.crm = newCRM(s.URL, filepath.Join(dir, "crm.json"), func() time.Time { return ta.now })
	return ta
}

// tasks asks the way the panel does, and gives the answer read and as it was sent.
func (ta *testApp) tasks(t *testing.T, method, body string) (tasksOut, string) {
	t.Helper()
	w := ta.call(method, "/api/tasks", body, nil)
	if w.Code != 200 {
		t.Fatalf("%s /api/tasks %s = %d: %s", method, body, w.Code, w.Body)
	}
	var out tasksOut
	if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil {
		t.Fatalf("the answer %q: %v", w.Body, err)
	}
	return out, w.Body.String()
}

func taskIDs(out tasksOut) string {
	ids := []string{}
	for _, task := range out.Tasks {
		ids = append(ids, task.ID)
	}
	return strings.Join(ids, " ")
}

func TestWithoutAKeyTheCRMIsNotAsked(t *testing.T) {
	s := newCRMStub(t)
	ta := crmApp(t, t.TempDir(), s)
	out, raw := ta.tasks(t, "GET", "")
	if out.On || len(s.asked) != 0 {
		t.Errorf("on = %v, asked = %v", out.On, s.asked)
	}
	// The panel reads lists, also when they are empty.
	if !strings.Contains(raw, `"tasks":[]`) || !strings.Contains(raw, `"people":[]`) {
		t.Errorf("the answer: %s", raw)
	}
	if want := strings.TrimPrefix(s.URL, "http://"); out.Home != want {
		t.Errorf("home = %q, want %q", out.Home, want)
	}
	if w := ta.call("PUT", "/api/tasks", "", nil); w.Code != http.StatusMethodNotAllowed {
		t.Errorf("PUT = %d", w.Code)
	}
}

// The key opens the CRM, so it is kept the way the update token is: in a file its owner alone reads, and no route says it.
func TestTheKeyIsKeptForItsOwnerAndNeverGivenBack(t *testing.T) {
	dir := t.TempDir()
	s := newCRMStub(t)
	ta := crmApp(t, dir, s)
	// A pasted key often carries a space or a line end.
	out, raw := ta.tasks(t, "POST", `{"key":" `+goodKey+` \n"}`)
	if !out.On || out.Said != "" || taskIDs(out) != "t1" {
		t.Fatalf("after the key: %+v", out)
	}
	file := filepath.Join(dir, "crm.json")
	info, err := os.Stat(file)
	if err != nil || info.Mode().Perm() != 0o600 {
		t.Errorf("the file: %v, %v", info, err)
	}
	if b, _ := os.ReadFile(file); !strings.Contains(string(b), goodKey) {
		t.Errorf("the file does not hold the key: %s", b)
	}
	_, again := ta.tasks(t, "GET", "")
	for what, said := range map[string]string{
		"the answer to the key": raw,
		"the list":              again,
		"the overview":          ta.call("GET", "/api/system", "", nil).Body.String(),
		"now":                   ta.call("GET", "/api/now", "", nil).Body.String(),
	} {
		if strings.Contains(said, goodKey) {
			t.Errorf("%s gives the key back: %s", what, said)
		}
	}
	if out, _ := crmApp(t, dir, s).tasks(t, "GET", ""); !out.On || taskIDs(out) != "t1" {
		t.Errorf("after a restart: %+v", out)
	}
}

func TestABadKeyIsNotKept(t *testing.T) {
	dir := t.TempDir()
	s := newCRMStub(t)
	ta := crmApp(t, dir, s)
	for _, body := range []string{`{"key":"two words"}`, `{"key":"` + strings.Repeat("k", 5000) + `"}`, `{"key":"a\"b"}`, `{"who":"not an id"}`, `not json`} {
		if w := ta.call("POST", "/api/tasks", body, nil); w.Code != http.StatusBadRequest {
			t.Errorf("%.40s = %d: %s", body, w.Code, w.Body)
		}
	}
	if _, err := os.Stat(filepath.Join(dir, "crm.json")); err == nil {
		t.Error("something was kept")
	}
	if len(s.asked) != 0 {
		t.Errorf("the CRM was asked: %v", s.asked)
	}
}

// Everything not done is asked for, a page at a time, and comes back with the nearest date first.
func TestTheOpenTasksAreAskedForPageByPageAndSortedByDate(t *testing.T) {
	s := newCRMStub(t)
	s.pages = []string{
		`[{"id":"t1","title":"Later one","dueAt":"2026-12-20T09:00:00.000Z","status":"TODO","assigneeId":"m-karl"},
		  {"id":"t2","title":"No date","dueAt":null,"status":"IN_PROGRESS","assigneeId":"m-karl"}]`,
		`[{"id":"t3","title":"  First\none ","dueAt":"2026-12-10T09:00:00.000Z","status":"TODO","assigneeId":"m-dan"},
		  {"id":"t4","title":null,"dueAt":null,"status":null,"assigneeId":null},
		  {"id":"t5","title":"Done all the same","status":"DONE"},
		  {"id":"t6","title":"Deleted","status":"TODO","deletedAt":"2026-12-01T00:00:00.000Z"}]`,
	}
	ta := crmApp(t, t.TempDir(), s)
	out, _ := ta.tasks(t, "POST", `{"key":"`+goodKey+`"}`)
	if got := taskIDs(out); got != "t3 t1 t2 t4" {
		t.Fatalf("the tasks: %s (%+v)", got, out)
	}
	first, undated, untitled := out.Tasks[0], out.Tasks[2], out.Tasks[3]
	if first.Title != "First one" || first.Due != time.Date(2026, 12, 10, 9, 0, 0, 0, time.UTC).UnixMilli() || first.Who != "m-dan" {
		t.Errorf("the first: %+v", first)
	}
	if undated.Due != 0 || untitled.Title != "Untitled task" || untitled.Who != "" {
		t.Errorf("undated %+v, untitled %+v", undated, untitled)
	}
	if out.At != ta.now.UnixMilli() {
		t.Errorf("at = %d", out.At)
	}
	open := `/rest/tasks?depth=0&limit=200&filter=or(status[neq]:"DONE",status[is]:NULL)`
	want := []string{open, open + "&starting_after=c1", "/rest/workspaceMembers?depth=0&limit=200"}
	if strings.Join(s.asked, "\n") != strings.Join(want, "\n") {
		t.Errorf("asked:\n%s\nwant:\n%s", strings.Join(s.asked, "\n"), strings.Join(want, "\n"))
	}
}

// The key sees everybody's tasks. The person at this computer sees their own: picked by the name given at the
// first run when it fits one member, or by hand.
func TestTheTasksShownAreTheChosenPersons(t *testing.T) {
	dir := t.TempDir()
	s := newCRMStub(t)
	s.pages = []string{`[{"id":"t1","title":"A","assigneeId":"m-karl"},{"id":"t2","title":"B","assigneeId":"m-dan"},{"id":"t3","title":"C","assigneeId":null}]`}
	ta := crmApp(t, dir, s)
	ta.who = Who{Name: "karl", At: 1}
	out, _ := ta.tasks(t, "POST", `{"key":"`+goodKey+`"}`)
	if out.Who != "m-karl" || taskIDs(out) != "t1" {
		t.Fatalf("picked by name: who %q, tasks %s", out.Who, taskIDs(out))
	}
	if got := fmt.Sprint(out.People); got != "[{m-dan Sam T} {m-karl Alex Mets}]" {
		t.Errorf("people: %s", got)
	}
	asked := len(s.asked)
	if out, _ := ta.tasks(t, "POST", `{"who":"all"}`); out.Who != "all" || taskIDs(out) != "t1 t2 t3" {
		t.Errorf("everyone's: who %q, tasks %s", out.Who, taskIDs(out))
	}
	if out, _ := ta.tasks(t, "POST", `{"who":"m-dan"}`); taskIDs(out) != "t2" {
		t.Errorf("another's: %s", taskIDs(out))
	}
	if len(s.asked) != asked {
		t.Errorf("a choice asked the CRM again: %v", s.asked[asked:])
	}
	// The choice is kept, and a choice made by hand is not picked over.
	next := crmApp(t, dir, s)
	next.who = Who{Name: "Alex", At: 1}
	if out, _ := next.tasks(t, "GET", ""); out.Who != "m-dan" || taskIDs(out) != "t2" {
		t.Errorf("after a restart: who %q, tasks %s", out.Who, taskIDs(out))
	}

	// Two members of that first name: nobody is picked, and everyone's are shown until he picks.
	s.members = `[{"id":"a","name":{"firstName":"Alex","lastName":"A"}},{"id":"b","name":{"firstName":"Alex","lastName":"B"}}]`
	two := crmApp(t, t.TempDir(), s)
	two.who = Who{Name: "Alex", At: 1}
	if out, _ := two.tasks(t, "POST", `{"key":"`+goodKey+`"}`); out.Who != "" || taskIDs(out) != "t1 t2 t3" {
		t.Errorf("two of the name: who %q, tasks %s", out.Who, taskIDs(out))
	}
}

// A role that sees tasks and not the members: the tasks are there all the same, their people without names.
func TestMembersThatCannotBeReadLeaveTheTasks(t *testing.T) {
	s := newCRMStub(t)
	s.members = ""
	s.pages = []string{`[{"id":"t1","title":"A","assigneeId":"m-karl"},{"id":"t2","title":"B","assigneeId":"m-dan"},{"id":"t3","title":"C","assigneeId":"m-karl"}]`}
	out, _ := crmApp(t, t.TempDir(), s).tasks(t, "POST", `{"key":"`+goodKey+`"}`)
	if out.Said != "" || taskIDs(out) != "t1 t2 t3" || fmt.Sprint(out.People) != "[{m-dan } {m-karl }]" {
		t.Errorf("said %q, tasks %s, people %v", out.Said, taskIDs(out), out.People)
	}
}

func TestWhatTheCRMRefusesIsSaidInItsOwnWords(t *testing.T) {
	s := newCRMStub(t)
	ta := crmApp(t, t.TempDir(), s)
	out, _ := ta.tasks(t, "POST", `{"key":"another-key"}`)
	if !out.On || out.Said != "The CRM refused the key: Token invalid." || len(out.Tasks) != 0 {
		t.Errorf("a wrong key: %+v", out)
	}
	out, _ = ta.tasks(t, "POST", `{"key":"`+goodKey+`"}`)
	if out.Said != "" || taskIDs(out) != "t1" {
		t.Fatalf("the right key: %+v", out)
	}
	at := out.At

	// The CRM fails for a while: the list he had stays, with the hour it is from.
	ta.now = ta.now.Add(5 * time.Minute)
	s.refuse, s.say = 500, `{"statusCode":500,"messages":["Something broke."]}`
	out, _ = ta.tasks(t, "GET", "")
	if out.Said != "The CRM answered 500: Something broke." || taskIDs(out) != "t1" || out.At != at {
		t.Errorf("a failing CRM: %+v", out)
	}
	// A key it takes back: nothing of the list stays.
	s.refuse, s.say = 401, `{"message":"Expired."}`
	out, _ = ta.tasks(t, "POST", `{"fresh":true}`)
	if out.Said != "The CRM refused the key: Expired." || len(out.Tasks) != 0 || len(out.People) != 0 {
		t.Errorf("a key taken back: %+v", out)
	}
	s.Close()
	out, _ = ta.tasks(t, "POST", `{"fresh":true}`)
	if !strings.HasPrefix(out.Said, "The CRM could not be reached: ") || strings.Contains(out.Said, "rest/tasks") {
		t.Errorf("a CRM that is gone: %q", out.Said)
	}
}

func TestTheCRMIsAskedOnceAMinuteAtMost(t *testing.T) {
	s := newCRMStub(t)
	ta := crmApp(t, t.TempDir(), s)
	ta.tasks(t, "POST", `{"key":"`+goodKey+`"}`)
	ta.tasks(t, "GET", "")
	ta.now = ta.now.Add(59 * time.Second)
	ta.tasks(t, "GET", "")
	if n := s.times("/rest/tasks"); n != 1 {
		t.Errorf("within the minute it was asked %d times", n)
	}
	ta.now = ta.now.Add(2 * time.Second)
	ta.tasks(t, "GET", "")
	if n := s.times("/rest/tasks"); n != 2 {
		t.Errorf("after the minute: %d", n)
	}
	ta.tasks(t, "POST", `{"fresh":true}`)
	if n := s.times("/rest/tasks"); n != 3 {
		t.Errorf("asked for anew: %d", n)
	}
}

// The key is for the CRM's own address: it does not follow where an answer points, and never goes over a plain connection.
func TestTheKeyGoesToTheCRMsAddressOnly(t *testing.T) {
	var elsewhere int
	other := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { elsewhere++ }))
	defer other.Close()
	points := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, other.URL+r.URL.Path, http.StatusFound)
	}))
	defer points.Close()
	dir := t.TempDir()
	ta := newTestApp(t, dir)
	ta.crm = newCRM(points.URL, filepath.Join(dir, "crm.json"), func() time.Time { return ta.now })
	out, _ := ta.tasks(t, "POST", `{"key":"`+goodKey+`"}`)
	if out.Said != "The CRM answered 302." || elsewhere != 0 {
		t.Errorf("said %q, and elsewhere was asked %d times", out.Said, elsewhere)
	}

	for home, want := range map[string]bool{
		"https://crm.example.com": true, "http://127.0.0.1:4010": true, "http://crm.example.com": false,
		"https://crm.example.com/rest": false, "https://key@crm.example.com": false, "ftp://crm.example.com": false, "": false,
	} {
		if crmOK(home) != want {
			t.Errorf("crmOK(%q) = %v", home, !want)
		}
	}
	ta.crm = newCRM("http://example.com", filepath.Join(dir, "crm.json"), func() time.Time { return ta.now })
	if out, _ := ta.tasks(t, "GET", ""); !out.On || out.Said != "The CRM's address must begin with https://, so nothing is asked of it." {
		t.Errorf("a plain address: %+v", out)
	}
}

func TestDisconnectingForgetsTheKeyAndTheTasks(t *testing.T) {
	dir := t.TempDir()
	s := newCRMStub(t)
	ta := crmApp(t, dir, s)
	ta.tasks(t, "POST", `{"key":"`+goodKey+`"}`)
	ta.tasks(t, "POST", `{"who":"m-karl"}`)
	asked := len(s.asked)
	out, _ := ta.tasks(t, "POST", `{"key":""}`)
	if out.On || out.Who != "" || len(out.Tasks) != 0 || len(out.People) != 0 || out.At != 0 {
		t.Errorf("after disconnecting: %+v", out)
	}
	if b, _ := os.ReadFile(filepath.Join(dir, "crm.json")); strings.Contains(string(b), goodKey) || strings.Contains(string(b), "m-karl") {
		t.Errorf("the file still holds: %s", b)
	}
	if len(s.asked) != asked {
		t.Errorf("the CRM was asked after it: %v", s.asked[asked:])
	}
}

// The tasks are the CRM's. Here they are held for the panel to show, and nothing of them lies on this computer's disk.
func TestNothingOfTheTasksIsWrittenToDisk(t *testing.T) {
	dir := t.TempDir()
	ta := crmApp(t, dir, newCRMStub(t))
	if out, _ := ta.tasks(t, "POST", `{"key":"`+goodKey+`"}`); taskIDs(out) != "t1" {
		t.Fatalf("the tasks: %+v", out)
	}
	ta.Tick()
	filepath.WalkDir(dir, func(path string, d os.DirEntry, err error) error {
		if err == nil && !d.IsDir() {
			if b, _ := os.ReadFile(path); strings.Contains(string(b), "roofer") || strings.Contains(string(b), "Mets") {
				t.Errorf("%s holds a task or a member: %s", path, b)
			}
		}
		return nil
	})
}

// An answer that is no list of tasks is not "no tasks": the list he had stays, and a sentence says so.
func TestAnAnswerWithoutTheListIsNotTakenForNoTasks(t *testing.T) {
	for _, raw := range []string{`{}`, `{"data":{}}`, `{"data":{"tasks":null}}`, `{"data":{"people":[]}}`} {
		s := newCRMStub(t)
		ta := crmApp(t, t.TempDir(), s)
		if out, _ := ta.tasks(t, "POST", `{"key":"`+goodKey+`"}`); taskIDs(out) != "t1" {
			t.Fatalf("%s: before: %+v", raw, out)
		}
		s.raw = raw
		out, _ := ta.tasks(t, "POST", `{"fresh":true}`)
		if out.Said != "The CRM's answer could not be read." || taskIDs(out) != "t1" {
			t.Errorf("%s: said %q, tasks %q", raw, out.Said, taskIDs(out))
		}
	}
	// A list with nothing in it is one: he has no open tasks.
	s := newCRMStub(t)
	s.raw = `{"data":{"tasks":[]},"pageInfo":{"hasNextPage":false}}`
	ta := crmApp(t, t.TempDir(), s)
	if out, _ := ta.tasks(t, "POST", `{"key":"`+goodKey+`"}`); out.Said != "" || len(out.Tasks) != 0 || out.At == 0 {
		t.Errorf("an empty list: %+v", out)
	}
}

// A CRM that does not take the question for the open ones is asked for all of them, and the done ones are left out here.
func TestAQuestionTheCRMDoesNotTakeIsAskedMorePlainly(t *testing.T) {
	s := newCRMStub(t)
	s.noOpen = true
	s.pages = []string{`[{"id":"t1","title":"Open","status":"TODO","assigneeId":"m-karl"},{"id":"t2","title":"Done","status":"DONE","assigneeId":"m-karl"}]`}
	ta := crmApp(t, t.TempDir(), s)
	out, _ := ta.tasks(t, "POST", `{"key":"`+goodKey+`"}`)
	if out.Said != "" || taskIDs(out) != "t1" {
		t.Fatalf("said %q, tasks %q", out.Said, taskIDs(out))
	}
	if got := strings.Join(s.asked, "\n"); !strings.Contains(got, "/rest/tasks?depth=0&limit=200\n") {
		t.Errorf("asked:\n%s", got)
	}
	// Once it is known, the question it refuses is not put again.
	before := s.times("/rest/tasks")
	if out, _ = ta.tasks(t, "POST", `{"fresh":true}`); out.Said != "" || taskIDs(out) != "t1" || s.times("/rest/tasks") != before+1 {
		t.Errorf("again: said %q, tasks %q, asked %d more times", out.Said, taskIDs(out), s.times("/rest/tasks")-before)
	}
	// A CRM that is broken altogether is said to be, in its own words.
	s.refuse, s.say = 500, `{"statusCode":500,"messages":["Internal server error"]}`
	if out, _ = ta.tasks(t, "POST", `{"fresh":true}`); out.Said != "The CRM answered 500: Internal server error." || taskIDs(out) != "t1" {
		t.Errorf("broken: said %q, tasks %q", out.Said, taskIDs(out))
	}
}
