package main

import (
	"net/http"
	"regexp"
	"strings"
	"time"
)

// One task from the CRM, opened: its text read, a step in it ticked, the task ticked done, a note put under it.
// The CRM stays the one place a task is kept. Every change reads the task from the CRM first and is made to
// that text, so nothing is built on a copy from a minute ago; nothing of it is written to this computer's disk.
// Only the person's own task is changed: the one the CRM assigns to the member picked under "Whose tasks".

const (
	taskNoteMax = 4000    // letters in one note
	taskMax     = 200_000 // bytes of a task's text after a change
	notesHead   = "## Notes"
)

var (
	taskID = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)
	// A step: a numbered or a loose point, with or without a box. A CRM that writes the box anew may put "\" before it.
	// The spaces may be hard ones (the CRM's editor writes those too), and a box may have nothing after it.
	stepLine = regexp.MustCompile(`^([\s\p{Zs}]*(?:[-*+]|\d{1,3}[.)])[\s\p{Zs}]+)(?:\\?\[[ xX]\\?\](?:[\s\p{Zs}]+|$))?(.*)$`)
)

type taskOut struct {
	ID    string `json:"id"`
	Title string `json:"title"`
	Due   int64  `json:"due"`
	Who   string `json:"who"`
	Done  bool   `json:"done"`
	Mine  bool   `json:"mine"` // his own, so he can change it
	Body  string `json:"body"` // the task's text as the CRM keeps it (markdown)
}

type taskTick struct {
	Line int    `json:"line"` // the line of the text, counted from 0
	Was  string `json:"was"`  // the line as the panel showed it
	On   bool   `json:"on"`
}

// ticked gives the text with one step's box set, and false when that line is no longer the step the panel showed.
func ticked(body string, k taskTick) (string, bool) {
	lines := strings.Split(body, "\n")
	if k.Line < 0 || k.Line >= len(lines) || lines[k.Line] != k.Was {
		return "", false
	}
	m := stepLine.FindStringSubmatch(lines[k.Line])
	if m == nil {
		return "", false
	}
	box := "[ ] "
	if k.On {
		box = "[x] "
	}
	lines[k.Line] = m[1] + box + m[2]
	return strings.Join(lines, "\n"), true
}

// noted gives the text with a note on top under "Notes": when, by whom, and the words. A line of the note that
// would read as a heading is kept as plain words.
func noted(body, when, who, text string) string {
	lines := strings.Split(strings.ReplaceAll(text, "\r\n", "\n"), "\n")
	for i, l := range lines {
		if l = strings.TrimRight(l, " \t\r"); strings.HasPrefix(strings.TrimLeft(l, " \t"), "#") {
			l = `\` + strings.TrimLeft(l, " \t")
		}
		lines[i] = l
	}
	entry := "**" + when + " · " + who + "**\n\n" + strings.TrimSpace(strings.Join(lines, "\n"))
	all := strings.Split(body, "\n")
	for i, l := range all {
		if strings.TrimSpace(l) == notesHead {
			rest := strings.TrimLeft(strings.Join(all[i+1:], "\n"), "\n")
			out := strings.Join(all[:i+1], "\n") + "\n\n" + entry
			if rest != "" {
				out += "\n\n" + rest
			}
			return out
		}
	}
	if body = strings.TrimRight(body, "\n"); body != "" {
		body += "\n\n"
	}
	return body + notesHead + "\n\n" + entry
}

// Task opens one task and makes the one change asked for, if any. It gives the task as the CRM has it afterwards,
// or the status and the sentence that say why not.
func (c *CRM) Task(id, name string, tick *taskTick, done *bool, note *string) (taskOut, int, string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	var none taskOut
	if c.saved.Key == "" {
		return none, http.StatusConflict, "No CRM key is kept on this computer."
	}
	if !crmOK(c.home) {
		return none, http.StatusConflict, "The CRM's address must begin with https://, so nothing is asked of it."
	}
	read := func() (taskOut, string) {
		var got struct {
			Data struct {
				Task *struct {
					ID         string `json:"id"`
					Title      string `json:"title"`
					DueAt      string `json:"dueAt"`
					Status     string `json:"status"`
					AssigneeID string `json:"assigneeId"`
					Body       struct {
						Markdown string `json:"markdown"`
					} `json:"bodyV2"`
				} `json:"task"`
			} `json:"data"`
		}
		if said := c.get("/rest/tasks/"+id+"?depth=0", &got); said != "" {
			return none, said
		}
		t := got.Data.Task
		if t == nil || t.ID != id {
			return none, crmUnread
		}
		out := taskOut{ID: t.ID, Title: clipText(t.Title), Who: t.AssigneeID, Done: t.Status == "DONE", Body: t.Body.Markdown}
		out.Mine = c.saved.Who != "" && c.saved.Who != "all" && t.AssigneeID == c.saved.Who
		if out.Title == "" {
			out.Title = "Untitled task"
		}
		if due, err := time.Parse(time.RFC3339, t.DueAt); err == nil {
			out.Due = due.UnixMilli()
		}
		return out, ""
	}
	task, said := read()
	if said != "" {
		return none, http.StatusBadGateway, said
	}
	if tick == nil && done == nil && note == nil {
		return task, 200, ""
	}
	if c.saved.Who == "" || c.saved.Who == "all" {
		return none, http.StatusForbidden, "Press your own name under Whose tasks first: only your own tasks are changed from here."
	}
	if !task.Mine {
		return none, http.StatusForbidden, "This task is not yours in the CRM, so it is not changed from here."
	}
	var send map[string]any
	after := task // the task as it is once the CRM has taken the change
	switch {
	case tick != nil:
		body, ok := ticked(task.Body, *tick)
		if !ok {
			return none, http.StatusConflict, "The task changed in the CRM meanwhile, so nothing was ticked. It is shown anew."
		}
		send, after.Body = map[string]any{"bodyV2": map[string]string{"markdown": body}}, body
	case done != nil:
		status := "TODO"
		if *done {
			status = "DONE"
		}
		send, after.Done = map[string]any{"status": status}, *done
	default:
		text := strings.TrimSpace(*note)
		if text == "" || len([]rune(text)) > taskNoteMax {
			return none, http.StatusBadRequest, "A note is one to 4,000 letters."
		}
		if name = clipText(name); name == "" {
			name = "CyberFocus"
		}
		body := noted(task.Body, c.clock().Format("2 Jan 2006 15:04"), name, text)
		if len(body) > taskMax {
			return none, http.StatusBadRequest, "The task's text is full: this note does not fit."
		}
		send, after.Body = map[string]any{"bodyV2": map[string]string{"markdown": body}}, body
	}
	if said := c.do(http.MethodPatch, "/rest/tasks/"+id, send, nil); said != "" {
		return none, http.StatusBadGateway, said
	}
	// The list is asked anew the next time it is shown: a done task leaves it.
	c.asked = time.Time{}
	// The CRM took it. When it does not answer the read after it, what was sent is what it holds: saying "failed"
	// here would have him send the same note a second time.
	if task, said = read(); said != "" {
		return after, 200, ""
	}
	return task, 200, ""
}

func (a *App) oneTask(w http.ResponseWriter, r *http.Request) {
	var in struct {
		ID   string    `json:"id"`
		Tick *taskTick `json:"tick"`
		Done *bool     `json:"done"`
		Note *string   `json:"note"`
	}
	if !read(r, &in) || !taskID.MatchString(in.ID) {
		refuse(w, http.StatusBadRequest, "That is not a task of the CRM.")
		return
	}
	a.mu.Lock()
	name := a.who.Name
	a.mu.Unlock()
	task, code, said := a.crm.Task(in.ID, name, in.Tick, in.Done, in.Note)
	if said != "" {
		refuse(w, code, said)
		return
	}
	say(w, 200, task)
}
