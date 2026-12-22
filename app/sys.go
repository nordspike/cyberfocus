package main

import (
	"net/http"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
)

// The overview for the Settings screen: what runs where, whether each part works, and what is open now.
// Nothing here is new knowledge about the person: a title the record leaves out is left out here too.

type note struct {
	At   int64  `json:"at"`
	What string `json:"what"`
}

// note keeps the last things that went wrong, or were done by the program on its own, for the overview.
func (a *App) note(what string) {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.notes = append(a.notes, note{a.clock().UnixMilli(), what})
	if len(a.notes) > 30 {
		a.notes = a.notes[len(a.notes)-30:]
	}
}

type frontOut struct {
	App   string `json:"app"`
	Title string `json:"title"`
	Idle  int64  `json:"idle"` // seconds since the last key or mouse move
	Error string `json:"error"`
}

type recFiles struct {
	Days  int    `json:"days"`
	Bytes int64  `json:"bytes"`
	First string `json:"first"`
	Last  string `json:"last"`
}

type sysOut struct {
	Build     string   `json:"build"`
	Built     int64    `json:"built"`
	OS        string   `json:"os"`
	Started   int64    `json:"started"`
	Port      int      `json:"port"`
	Exe       string   `json:"exe"`
	Dir       string   `json:"dir"`
	Installed bool     `json:"installed"`
	Login     loginOut `json:"login"`
	Update    updOut   `json:"update"`
	Front     frontOut `json:"front"`
	Record    recFiles `json:"record"`
	Notes     []note   `json:"notes"`
}

// shown is an app as the overview may show it. A title is what the record keeps, so it is read only while the record
// runs: off or in a pause, the app is named and nothing more. A browser's window title and a private app's are left
// out as the record leaves them out (the extension gives a browser's titles, and it knows a private window), and so
// is the title of a program the system would not name, which cannot be told from either.
func (a *App) shown(f Front) Front {
	rec := a.rec.Status()
	runs := rec.On && rec.Paused <= a.clock().UnixMilli()
	if runs {
		f = own(f)
	}
	if !runs || f.ID == "" || browserKey(f.ID, f.Name) != "" || a.rec.hides(f.Name, f.ID) {
		f.Title = ""
	}
	f.Title = clipText(f.Title)
	return f
}

func (a *App) system() sysOut {
	out := sysOut{Build: a.build, OS: runtime.GOOS, Started: a.started.UnixMilli(), Port: a.port, Exe: a.exe, Dir: a.dir,
		Installed: a.installed, Login: a.loginState(), Notes: []note{}}
	out.Built, _ = strconv.ParseInt(built, 10, 64)
	if a.upd != nil {
		out.Update = a.upd.State()
	}
	// One look, now: the proof that this computer answers what the record asks of it.
	front, err := a.sys.Front()
	front = a.shown(front)
	out.Front = frontOut{App: front.Name, Title: front.Title}
	if err != nil {
		out.Front.Error = err.Error()
	}
	if idle, err := a.sys.Idle(); err != nil {
		out.Front.Error = strings.TrimSpace(out.Front.Error + " The idle time could not be read: " + err.Error())
	} else {
		out.Front.Idle = int64(idle.Seconds())
	}
	files := dayFiles(a.rec.dir)
	out.Record.Days = len(files)
	for _, f := range files {
		out.Record.Bytes += fileSize(f)
	}
	if len(files) > 0 {
		out.Record.First = strings.TrimSuffix(filepath.Base(files[0]), ".jsonl")
		out.Record.Last = strings.TrimSuffix(filepath.Base(files[len(files)-1]), ".jsonl")
	}
	a.mu.Lock()
	out.Notes = append(out.Notes, a.notes...)
	a.mu.Unlock()
	return out
}

type openWin struct {
	App   string `json:"app"`
	Title string `json:"title"`
}

type openOut struct {
	At       int64     `json:"at"`
	Windows  []openWin `json:"windows"`
	Programs int       `json:"programs"`
	Error    string    `json:"error"`
}

// windowLister is a system that can name the windows a person has open. Windows gives their titles; the Mac the apps only.
type windowLister interface {
	Windows() ([]Front, error)
}

func (a *App) openNow() openOut {
	out := openOut{At: a.clock().UnixMilli(), Windows: []openWin{}, Programs: len(a.sys.Running())}
	lister, ok := a.sys.(windowLister)
	if !ok {
		return out
	}
	wins, err := lister.Windows()
	if err != nil {
		out.Error = err.Error()
	}
	for _, f := range wins {
		if len(out.Windows) == 200 {
			break
		}
		f = a.shown(f)
		out.Windows = append(out.Windows, openWin{f.Name, f.Title})
	}
	return out
}

// Who this computer's person is: asked once, at the first run, and carried by every report.
type Who struct {
	Name string `json:"name"`
	At   int64  `json:"at"`
}

func (a *App) setWho(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Name string `json:"name"`
	}
	if !read(r, &in) {
		refuse(w, http.StatusBadRequest, "The name could not be read.")
		return
	}
	who := Who{Name: clipText(strings.Join(strings.Fields(in.Name), " ")), At: a.clock().UnixMilli()}
	if len([]rune(who.Name)) > 60 {
		who.Name = string([]rune(who.Name)[:60])
	}
	if err := save(filepath.Join(a.dir, "who.json"), who); err != nil {
		refuse(w, http.StatusInternalServerError, "The name could not be saved.")
		return
	}
	a.mu.Lock()
	a.who = who
	a.mu.Unlock()
	say(w, 200, a.now())
}
