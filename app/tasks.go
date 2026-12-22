package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"os"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Tasks from the CRM (Twenty). The open ones are asked for with a key typed in once. The key is kept in a file its
// owner alone reads and is never given back; it goes to the CRM's own address only, over https.
// The tasks are held for the panel to show: nothing of them is written to disk, to the record or into a report.
// One he puts on Today is from then on a line of his, kept and reported as his lines are.

const (
	crmHome    = "https://crm.example.com"
	crmFresh   = time.Minute // an answer younger than this is given again without asking
	crmPages   = 5           // of 200 tasks each
	crmOpen    = `or(status[neq]:"DONE",status[is]:NULL)`
	crmRefused = "The CRM refused the key"
	crmAnswer  = "The CRM answered " // followed by the status it gave
	crmUnread  = "The CRM's answer could not be read."
)

type Task struct {
	ID    string `json:"id"`
	Title string `json:"title"`
	Due   int64  `json:"due"` // Unix ms; 0 without a date
	Who   string `json:"who"` // the member it is assigned to; "" for nobody
}

type Person struct {
	ID   string `json:"id"`
	Name string `json:"name"` // "" when the key may not read the members
}

type tasksOut struct {
	On     bool     `json:"on"`  // a key is kept
	Who    string   `json:"who"` // whose tasks these are: a member's id, "all", or "" while nobody was picked
	Tasks  []Task   `json:"tasks"`
	People []Person `json:"people"`
	At     int64    `json:"at"`   // when the CRM last gave the list, Unix ms
	Said   string   `json:"said"` // why not, when it did not
	Home   string   `json:"home"`
}

type crmSaved struct {
	Key string `json:"key,omitempty"`
	Who string `json:"who,omitempty"`
}

type CRM struct {
	home, file string
	client     *http.Client
	clock      func() time.Time

	mu     sync.Mutex // held while the CRM is asked: one ask at a time, and the panel waits for it
	saved  crmSaved
	tasks  []Task
	people []Person
	at     int64
	said   string
	asked  time.Time
	plain  bool // this CRM does not take the question for the open ones, so it is asked for all of them
}

var errNotKept = errors.New("neither a key nor a person")

func newCRM(home, file string, clock func() time.Time) *CRM {
	c := &CRM{home: home, file: file, clock: clock}
	// It does not follow where an answer points: the key is for this one address.
	c.client = &http.Client{Timeout: 15 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	load(file, &c.saved)
	return c
}

// crmOK says whether an address may be sent the key: an https one, or this computer itself (where the tests' stand-in is).
func crmOK(home string) bool {
	u, err := url.Parse(home)
	if err != nil || u.Host == "" || u.User != nil || u.Path != "" || u.RawQuery != "" || u.Fragment != "" {
		return false
	}
	return u.Scheme == "https" || u.Scheme == "http" && u.Hostname() == "127.0.0.1"
}

// Set keeps a new key or a new choice of person. An empty key forgets the key, the choice and the list.
func (c *CRM) Set(key, who *string) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	next := c.saved
	if key != nil {
		if next.Key = strings.TrimSpace(*key); len(next.Key) > 4096 || strings.ContainsAny(next.Key, " \t\r\n\"\\") {
			return errNotKept
		}
		if next.Key == "" {
			next = crmSaved{}
		}
	}
	if who != nil {
		if next.Who = *who; next.Who == "" || len(next.Who) > 64 || strings.ContainsAny(next.Who, " \t\r\n\"\\") {
			return errNotKept
		}
	}
	if next == c.saved {
		return nil
	}
	err := save(c.file, next)
	if next == (crmSaved{}) {
		if err = os.Remove(c.file); errors.Is(err, os.ErrNotExist) {
			err = nil
		}
	}
	if err != nil {
		return err
	}
	if next.Key != c.saved.Key {
		c.tasks, c.people, c.at, c.said, c.asked, c.plain = nil, nil, 0, "", time.Time{}, false
	}
	c.saved = next
	return nil
}

// State is what the panel shows. The CRM is asked when its last answer is older than a minute, or when asked anew.
// `name` is what this computer's person is called (the first run asked).
func (c *CRM) State(fresh bool, name string) tasksOut {
	c.mu.Lock()
	defer c.mu.Unlock()
	out := tasksOut{On: c.saved.Key != "", Tasks: []Task{}, People: []Person{}, Home: strings.TrimPrefix(strings.TrimPrefix(c.home, "https://"), "http://")}
	if !out.On {
		return out
	}
	if now := c.clock(); fresh || c.asked.IsZero() || now.Before(c.asked) || now.Sub(c.asked) >= crmFresh {
		c.asked = now
		c.ask(name)
	}
	out.Who, out.At, out.Said = c.saved.Who, c.at, c.said
	out.People = append(out.People, c.people...)
	for _, t := range c.tasks {
		if out.Who == "" || out.Who == "all" || t.Who == out.Who {
			out.Tasks = append(out.Tasks, t)
		}
	}
	return out
}

// ask takes the open tasks and the members' names from the CRM. A failure leaves the list he had and says why;
// a refused key leaves nothing.
func (c *CRM) ask(name string) {
	if !crmOK(c.home) {
		c.said = "The CRM's address must begin with https://, so nothing is asked of it."
		return
	}
	open := "&filter=" + url.QueryEscape(crmOpen)
	if c.plain {
		open = ""
	}
	tasks, said := c.list(open)
	if open != "" && strings.HasPrefix(said, crmAnswer) {
		// It answered, and not with the list: the question for the open ones may be what it does not take.
		// Asked for all of them, the done ones are left out here.
		if tasks, said = c.list(""); said == "" {
			c.plain = true
		}
	}
	if c.said = said; said != "" {
		if strings.HasPrefix(said, crmRefused) {
			c.tasks, c.people, c.at = nil, nil, 0
		}
		return
	}
	// The nearest date first, those without a date last.
	sort.SliceStable(tasks, func(i, j int) bool {
		a, b := tasks[i], tasks[j]
		if (a.Due == 0) != (b.Due == 0) {
			return b.Due == 0
		}
		if a.Due != b.Due {
			return a.Due < b.Due
		}
		return strings.ToLower(a.Title) < strings.ToLower(b.Title)
	})

	var got struct {
		Data struct {
			Members []struct {
				ID   string `json:"id"`
				Name struct {
					First string `json:"firstName"`
					Last  string `json:"lastName"`
				} `json:"name"`
			} `json:"workspaceMembers"`
		} `json:"data"`
	}
	people, seen := []Person{}, map[string]bool{}
	// A key that may not read the members still gets its tasks: their people are then without names.
	if c.get("/rest/workspaceMembers?depth=0&limit=200", &got) == "" {
		for _, m := range got.Data.Members {
			if m.ID != "" && !seen[m.ID] {
				seen[m.ID] = true
				people = append(people, Person{m.ID, clipText(m.Name.First + " " + m.Name.Last)})
			}
		}
	}
	for _, t := range tasks {
		if t.Who != "" && !seen[t.Who] {
			seen[t.Who] = true
			people = append(people, Person{ID: t.Who})
		}
	}
	sort.Slice(people, func(i, j int) bool {
		a, b := people[i], people[j]
		if (a.Name == "") != (b.Name == "") {
			return b.Name == ""
		}
		if a.Name != b.Name {
			return a.Name < b.Name
		}
		return a.ID < b.ID
	})
	c.tasks, c.people, c.at = tasks, people, c.clock().UnixMilli()

	// Nobody picked yet: when this computer's person shares a first name with one member, that member is picked.
	if first := strings.Fields(strings.ToLower(name)); c.saved.Who == "" && len(first) > 0 {
		var fits []string
		for _, p := range people {
			if f := strings.Fields(strings.ToLower(p.Name)); len(f) > 0 && f[0] == first[0] {
				fits = append(fits, p.ID)
			}
		}
		if len(fits) == 1 {
			c.saved.Who = fits[0]
			// Not saved, it is picked again at the next start.
			save(c.file, c.saved)
		}
	}
}

// list takes the tasks page by page, `open` being the question for the open ones or "", and gives the sentence
// that says why not, or "".
func (c *CRM) list(open string) ([]Task, string) {
	tasks := []Task{}
	for page, after := 0, ""; page < crmPages; page++ {
		var got struct {
			Data struct {
				Tasks []struct {
					ID         string `json:"id"`
					Title      string `json:"title"`
					DueAt      string `json:"dueAt"`
					Status     string `json:"status"`
					AssigneeID string `json:"assigneeId"`
					DeletedAt  string `json:"deletedAt"`
				} `json:"tasks"`
			} `json:"data"`
			PageInfo struct {
				HasNextPage bool   `json:"hasNextPage"`
				EndCursor   string `json:"endCursor"`
			} `json:"pageInfo"`
		}
		path := "/rest/tasks?depth=0&limit=200" + open
		if after != "" {
			path += "&starting_after=" + url.QueryEscape(after)
		}
		if said := c.get(path, &got); said != "" {
			return nil, said
		}
		if got.Data.Tasks == nil {
			// An answer without the list is not "no tasks".
			return nil, crmUnread
		}
		for _, t := range got.Data.Tasks {
			// The done ones were not asked for; a CRM that gives them all the same is not believed.
			if t.ID == "" || t.Status == "DONE" || t.DeletedAt != "" {
				continue
			}
			task := Task{ID: t.ID, Title: clipText(t.Title), Who: t.AssigneeID}
			if task.Title == "" {
				task.Title = "Untitled task"
			}
			if due, err := time.Parse(time.RFC3339, t.DueAt); err == nil {
				task.Due = due.UnixMilli()
			}
			tasks = append(tasks, task)
		}
		if after = got.PageInfo.EndCursor; !got.PageInfo.HasNextPage || after == "" {
			break
		}
	}
	return tasks, ""
}

// get asks the CRM for one list into v, and gives the sentence that says why not, or "".
func (c *CRM) get(path string, v any) string { return c.do(http.MethodGet, path, nil, v) }

// do asks the CRM, with `send` as JSON when there is something to send, and reads its answer into v when v is given.
// It gives the sentence that says why not, or "".
func (c *CRM) do(method, path string, send, v any) string {
	var body io.Reader
	if send != nil {
		b, err := json.Marshal(send)
		if err != nil {
			return "The CRM could not be asked."
		}
		body = bytes.NewReader(b)
	}
	req, err := http.NewRequest(method, c.home+path, body)
	if err != nil {
		return "The CRM could not be asked."
	}
	if send != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	req.Header.Set("Authorization", "Bearer "+c.saved.Key)
	req.Header.Set("Accept", "application/json")
	req.Header.Set("User-Agent", "DeepFocus")
	res, err := c.client.Do(req)
	if err != nil {
		// The error names the whole address asked. The reason alone says enough.
		var asked *url.Error
		if errors.As(err, &asked) {
			err = asked.Err
		}
		return "The CRM could not be reached: " + short(err) + "."
	}
	defer res.Body.Close()
	answer, err := io.ReadAll(io.LimitReader(res.Body, 16<<20))
	if res.StatusCode == http.StatusOK {
		if err != nil || v != nil && json.Unmarshal(answer, v) != nil {
			return crmUnread
		}
		return ""
	}
	// Why, in its own words, when it says them the way Twenty does.
	var told struct {
		Messages []string `json:"messages"`
		Message  string   `json:"message"`
	}
	json.Unmarshal(answer, &told)
	said := crmAnswer + strconv.Itoa(res.StatusCode)
	if res.StatusCode == http.StatusUnauthorized || res.StatusCode == http.StatusForbidden {
		said = crmRefused
	}
	if why := strings.TrimRight(clipText(strings.Join(append(told.Messages, told.Message), " ")), "."); why != "" {
		said += ": " + why
	}
	return said + "."
}

func (a *App) setTasks(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Key   *string `json:"key"`
		Who   *string `json:"who"`
		Fresh bool    `json:"fresh"`
	}
	if r.Method == http.MethodPost {
		if !read(r, &in) {
			refuse(w, http.StatusBadRequest, "The request could not be read.")
			return
		}
		if err := a.crm.Set(in.Key, in.Who); errors.Is(err, errNotKept) {
			refuse(w, http.StatusBadRequest, "That is not a key the CRM gives, or not one of its people.")
			return
		} else if err != nil {
			refuse(w, http.StatusInternalServerError, "That could not be saved, so nothing changed: "+short(err)+".")
			return
		}
	}
	a.mu.Lock()
	name := a.who.Name
	a.mu.Unlock()
	say(w, 200, a.crm.State(in.Fresh || in.Key != nil, name))
}
