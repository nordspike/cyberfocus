package main

import (
	"net/http"
	"path/filepath"
	"runtime"
	"strings"
)

// Start at login. Each system keeps its own list of what starts when a person signs in (login_*.go);
// the entry starts the program the way a double-click does, so the panel opens and the record is seen to run.

type Login interface {
	Path() (string, error) // the program the entry starts; "" when there is no entry
	Set(path string) error // "" takes the entry off
}

type loginOut struct {
	Can   bool   `json:"can"`
	On    bool   `json:"on"`
	Path  string `json:"path"`
	Here  bool   `json:"here"` // the entry starts the copy that runs now
	Error string `json:"error"`
}

func samePath(a, b string) bool {
	a, b = filepath.Clean(a), filepath.Clean(b)
	if runtime.GOOS == "windows" {
		return strings.EqualFold(a, b)
	}
	return a == b
}

// runLine is the entry Windows keeps: the path in quotes, so a space in it is not read as the end.
func runLine(path string) string { return `"` + path + `"` }

func runPath(line string) string {
	line = strings.TrimSpace(line)
	if rest, ok := strings.CutPrefix(line, `"`); ok {
		path, _, _ := strings.Cut(rest, `"`)
		return path
	}
	return line
}

func (a *App) loginState() loginOut {
	if a.login == nil {
		return loginOut{}
	}
	path, err := a.login.Path()
	out := loginOut{Can: true, On: path != "", Path: path, Here: path != "" && samePath(path, a.exe)}
	if err != nil {
		out.Error = err.Error()
	}
	return out
}

type loginChoice struct {
	Off bool `json:"off"`
}

// settleLogin runs once when the program starts. An installed copy puts itself on the list, unless that was switched off;
// an entry that starts another copy (an update, a move) is pointed at the one that runs.
func (a *App) settleLogin(installed bool) {
	if a.login == nil {
		return
	}
	var choice loginChoice
	load(filepath.Join(a.dir, "login.json"), &choice)
	if choice.Off {
		return
	}
	path, err := a.login.Path()
	if err != nil {
		a.note("Start at login could not be read: " + err.Error())
		return
	}
	if (path == "" && installed) || (path != "" && !samePath(path, a.exe)) {
		if err := a.login.Set(a.exe); err != nil {
			a.note("Start at login could not be set: " + err.Error())
		}
	}
}

func (a *App) setLogin(w http.ResponseWriter, r *http.Request) {
	var in struct {
		On bool `json:"on"`
	}
	if a.login == nil {
		refuse(w, http.StatusConflict, "Start at login is not there for this copy.")
		return
	}
	if !read(r, &in) {
		refuse(w, http.StatusBadRequest, "The request could not be read.")
		return
	}
	path := ""
	if in.On {
		path = a.exe
	}
	if err := a.login.Set(path); err != nil {
		refuse(w, http.StatusInternalServerError, "Start at login could not be changed: "+err.Error()+".")
		return
	}
	save(filepath.Join(a.dir, "login.json"), loginChoice{Off: !in.On})
	say(w, 200, a.system())
}
