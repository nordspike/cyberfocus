package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"time"

	"deepfocus/team"
)

// The panel's lines, blocks and music live in the browser that shows it. The program keeps the newest copy it was
// sent, so a window that holds nothing takes it up: CYBERFOCUS' own window after a tab, a browser whose data was
// cleared. The program reads only the filed blocks' numbers of it (for the record), and no report or diagnostics file is made from it.

func (a *App) keptFile() string { return filepath.Join(a.dir, "state.json") }

// giveState answers with the copy, or with none when there is none or it cannot be read.
func (a *App) giveState(w http.ResponseWriter) {
	a.mu.Lock()
	b, err := os.ReadFile(a.keptFile())
	a.mu.Unlock()
	kept := json.RawMessage("null")
	if b = bytes.TrimSpace(b); err == nil && len(b) > 0 && b[0] == '{' && json.Valid(b) {
		kept = b
	}
	say(w, 200, map[string]json.RawMessage{"state": kept})
}

// keepState takes the place of the copy with the one sent: whole or not at all.
func (a *App) keepState(w http.ResponseWriter, r *http.Request) {
	var in struct {
		State json.RawMessage `json:"state"`
	}
	if !read(r, &in) || len(in.State) == 0 || in.State[0] != '{' {
		refuse(w, http.StatusBadRequest, "A state is one object, of a megabyte at most.")
		return
	}
	a.mu.Lock()
	err := save(a.keptFile(), in.State)
	a.mu.Unlock()
	if err != nil {
		refuse(w, http.StatusInternalServerError, "The copy of the lines could not be kept: "+err.Error())
		return
	}
	// A block the panel filed since the last copy goes into the record as numbers (team/block.go).
	for _, b := range team.New(in.State, filepath.Join(a.dir, "record", "blocks.json"), a.clock()) {
		a.rec.Block(b, team.Parts(b, time.Local))
	}
	say(w, 200, map[string]bool{"kept": true})
}
