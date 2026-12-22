// Package team is Deep Focus on a firm's computers, as far as the free pilot goes (P0): the company build's org.json,
// the staff notice and its reading, the check-in's start on a new computer, and a filed block's numbers for the record.
// Nothing here sends anything anywhere. It has its own line ceiling (panel/scripts/measure.mjs), apart from the program's.
package team

import (
	"encoding/json"
	"errors"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

// Org is a firm's company build: org.json beside the program, copied into the data folder at its first start.
type Org struct {
	V       int    `json:"v"`
	Name    string `json:"name"`         // the firm, as its staff know it
	Contact string `json:"contact"`      // who answers questions about the record: an address or a number
	Notice  int    `json:"notice"`       // the notice's version: a higher one is shown again, before anything else
	Keep    int    `json:"keep"`         // months the firm keeps a report it was sent; 0 is 12
	CRM     string `json:"crm"`          // the CRM's https address, or "" for none: then Tasks is not there
	EN      string `json:"en,omitempty"` // the notice in the firm's own words; both or neither, empty for the template
	ET      string `json:"et,omitempty"`
}

const file = "org.json"

// Clean says whether a firm's file can be used, and gives it as it is used.
func Clean(o Org) (Org, error) {
	o.Name, o.Contact = strings.TrimSpace(o.Name), strings.TrimSpace(o.Contact)
	o.CRM = strings.TrimSuffix(strings.TrimSpace(o.CRM), "/")
	if o.Keep == 0 {
		o.Keep = 12
	}
	plain := func(s string, most int) bool {
		return s != "" && len([]rune(s)) <= most && !strings.ContainsFunc(s, func(r rune) bool { return r < 0x20 || r == 0x7f })
	}
	switch {
	case o.V != 1:
		return o, errors.New("not version 1")
	case !plain(o.Name, 80):
		return o, errors.New("the firm's name is missing or too long")
	case !plain(o.Contact, 120):
		return o, errors.New("the contact is missing or too long")
	case o.Notice < 1 || o.Notice > 1_000_000:
		return o, errors.New("the notice has no version")
	case o.Keep < 1 || o.Keep > 24:
		return o, errors.New("reports are kept 1 to 24 months")
	case (o.EN == "") != (o.ET == "") || len([]rune(o.EN)) > 20_000 || len([]rune(o.ET)) > 20_000:
		return o, errors.New("the notice's own words come in English and Estonian, or not at all")
	}
	if o.CRM != "" {
		u, err := url.Parse(o.CRM)
		if err != nil || u.Scheme != "https" || u.Host == "" || u.RawQuery != "" || u.User != nil {
			return o, errors.New("the CRM is not an https address")
		}
	}
	return o, nil
}

func read(path string) (Org, bool, error) {
	b, err := os.ReadFile(path)
	if err != nil {
		return Org{}, false, nil
	}
	var o Org
	if err := json.Unmarshal(b, &o); err != nil {
		return o, false, err
	}
	o, err = Clean(o)
	return o, err == nil, err
}

// save writes a small file whole or not at all, readable by its owner only.
func save(path string, v any) error {
	b, err := json.MarshalIndent(v, "", "  ")
	if err != nil {
		return err
	}
	if err := os.WriteFile(path+".new", append(b, '\n'), 0o600); err != nil {
		return err
	}
	return os.Rename(path+".new", path)
}

// Load is the firm this computer works for, from the data folder.
func Load(dataDir string) (Org, bool) {
	o, ok, _ := read(filepath.Join(dataDir, file))
	return o, ok
}

// Adopt takes the org.json that lies beside the program into the data folder, when it is newer than the one kept there,
// so it holds after the download is gone. It gives the firm, and a sentence for "Noted by the program" when it took one
// or could not read one.
func Adopt(exeDir, dataDir string) (Org, bool, string) {
	kept, ok := Load(dataDir)
	if exeDir == "" || filepath.Clean(exeDir) == filepath.Clean(dataDir) {
		return kept, ok, ""
	}
	found, good, err := read(filepath.Join(exeDir, file))
	switch {
	case err != nil:
		return kept, ok, "The firm's org.json beside the program could not be read, so it was not taken: " + err.Error() + "."
	case !good || (ok && found.Notice <= kept.Notice):
		return kept, ok, ""
	}
	if os.MkdirAll(dataDir, 0o700) != nil || save(filepath.Join(dataDir, file), found) != nil {
		return kept, ok, "The firm's org.json could not be kept in the data folder."
	}
	return found, true, "Deep Focus works for " + found.Name + " on this computer (notice " + strconv.Itoa(found.Notice) + ")."
}

// The reading of the notice: the newest version read on this computer, and when.
type ack struct {
	Notice int   `json:"notice"`
	At     int64 `json:"at"`
}

func acked(dataDir string) int {
	var a ack
	b, err := os.ReadFile(filepath.Join(dataDir, "notice.json"))
	if err != nil || json.Unmarshal(b, &a) != nil {
		return 0
	}
	return a.Notice
}

// Acked says whether the firm's newest notice was read here; Ever, whether any was.
func Acked(dataDir string, o Org) bool { return acked(dataDir) >= o.Notice }
func Ever(dataDir string) bool         { return acked(dataDir) > 0 }

// Ack keeps that a version was read, at a time.
func Ack(dataDir string, notice int, at time.Time) error {
	return save(filepath.Join(dataDir, "notice.json"), ack{notice, at.UnixMilli()})
}

// Shown is the firm as the panel shows it.
type Shown struct {
	Name    string `json:"name"`
	Contact string `json:"contact"`
	Notice  int    `json:"notice"`
	EN      string `json:"en"`
	ET      string `json:"et"`
	Acked   bool   `json:"acked"`
	Tasks   bool   `json:"tasks"` // a CRM is named, so Tasks is there
}

func View(o Org, read bool) Shown {
	en, et := Text(o)
	return Shown{Name: o.Name, Contact: o.Contact, Notice: o.Notice, EN: en, ET: et, Acked: read, Tasks: o.CRM != ""}
}

// Existing says whether Deep Focus ran on this computer before: a name, a record, the lines or the check-in's settings.
func Existing(dataDir string) bool {
	for _, name := range []string{"who.json", "state.json", "checkin.json"} {
		if _, err := os.Stat(filepath.Join(dataDir, name)); err == nil {
			return true
		}
	}
	days, _ := filepath.Glob(filepath.Join(dataDir, "record", "*.jsonl"))
	return len(days) > 0
}

// Tell says whether to tell this person, once, that the check-in's pictures stay on here while new computers start
// with them off. It is decided at the first start of this build and kept in told.json, so a person who switches
// pictures on later is never told.
func Tell(dataDir string, existing, shots bool) bool {
	path := filepath.Join(dataDir, "told.json")
	var t struct {
		Shots bool `json:"shots"`
	}
	if b, err := os.ReadFile(path); err == nil && json.Unmarshal(b, &t) == nil {
		return t.Shots
	}
	t.Shots = existing && shots
	if save(path, t) != nil {
		return false
	}
	return t.Shots
}

// Told keeps that the person saw it.
func Told(dataDir string) error {
	return save(filepath.Join(dataDir, "told.json"), map[string]bool{"shots": false})
}
