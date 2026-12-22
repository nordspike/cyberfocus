package main

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"unicode/utf8"
)

// The notebook: what the person at this computer writes down for themself, with the pictures pasted into it.
// It lies beside the record and is no part of it: nothing here goes into a day of the record, the overview or a report.
//
// On disk, under notes/ in the data folder: one file a note, pics/ with each picture under a name made from what is in it,
// and deleted/ where a deleted note is set aside. Nothing in these folders is ever removed by the program.

// Entry is one note. Its title is its first line; a picture is a line of its own that names the picture's file.
type Entry struct {
	ID      string `json:"id"`
	Text    string `json:"text"`
	Made    int64  `json:"made"`
	Changed int64  `json:"changed"`
}

const (
	noteMax = 200_000  // bytes of text in one note
	picMax  = 10 << 20 // bytes in one picture
)

// The kinds of picture taken, told from the file's first bytes and never from what the sender calls it.
var picKinds = map[string]string{"image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp"}

// One note is changed at a time, so two windows cannot leave half of each.
var book sync.Mutex

func plain(s string, digits string) bool {
	for _, c := range s {
		if !strings.ContainsRune(digits, c) {
			return false
		}
	}
	return true
}

// noteID says whether s is a name this program gives a note. Nothing else is ever joined to a folder's path.
func noteID(s string) bool {
	return len(s) >= 6 && len(s) <= 24 && plain(s, "abcdefghijklmnopqrstuvwxyz0123456789")
}

// picName says whether s is a name this program gives a picture: 32 signs of its sum, and its kind.
func picName(s string) bool {
	sum, kind, ok := strings.Cut(s, ".")
	if !ok || len(sum) != 32 || !plain(sum, "0123456789abcdef") {
		return false
	}
	for _, known := range picKinds {
		if kind == known {
			return true
		}
	}
	return false
}

func (a *App) notesDir(sub ...string) string {
	return filepath.Join(append([]string{a.dir, "notes"}, sub...)...)
}

func (a *App) listNotes(w http.ResponseWriter) {
	book.Lock()
	defer book.Unlock()
	out := struct {
		Notes  []Entry `json:"notes"`
		Unread int     `json:"unread"` // files that could not be read; they are left as they are
	}{Notes: []Entry{}}
	files, _ := os.ReadDir(a.notesDir())
	for _, f := range files {
		id, isNote := strings.CutSuffix(f.Name(), ".json")
		if f.IsDir() || !isNote {
			continue
		}
		var e Entry
		if !noteID(id) || !load(a.notesDir(f.Name()), &e) || e.ID != id {
			out.Unread++
			continue
		}
		out.Notes = append(out.Notes, e)
	}
	sort.Slice(out.Notes, func(i, j int) bool {
		if out.Notes[i].Changed != out.Notes[j].Changed {
			return out.Notes[i].Changed > out.Notes[j].Changed
		}
		return out.Notes[i].ID > out.Notes[j].ID
	})
	say(w, 200, out)
}

// writeNote keeps a new note, or the new text of one that is there. A name nothing is kept under makes no note:
// a window left open on a deleted note does not bring it back by a late save.
func (a *App) writeNote(w http.ResponseWriter, r *http.Request) {
	var in struct {
		ID   string `json:"id"`
		Text string `json:"text"`
	}
	const tooLong = "A note holds about 200,000 letters. Put the rest in a second note."
	// On its way a letter can take up to six bytes; past this the text is too long whatever it holds.
	const bodyMax = 6*noteMax + 1024
	b, err := io.ReadAll(io.LimitReader(r.Body, bodyMax+1))
	if len(b) > bodyMax {
		refuse(w, http.StatusRequestEntityTooLarge, tooLong)
		return
	}
	if err != nil || json.Unmarshal(b, &in) != nil {
		refuse(w, http.StatusBadRequest, "The note could not be read.")
		return
	}
	in.Text = strings.ReplaceAll(in.Text, "\r\n", "\n")
	if utf8.RuneCountInString(in.Text) > noteMax {
		refuse(w, http.StatusRequestEntityTooLarge, tooLong)
		return
	}
	now := a.clock().UnixMilli()
	book.Lock()
	defer book.Unlock()
	e := Entry{ID: in.ID, Made: now}
	if in.ID == "" {
		var salt [3]byte
		rand.Read(salt[:])
		e.ID = strconv.FormatInt(now, 36) + hex.EncodeToString(salt[:])
		if err := os.MkdirAll(a.notesDir(), 0o700); err != nil {
			refuse(w, http.StatusInternalServerError, "The note could not be saved: its folder could not be made.")
			return
		}
	} else if !noteID(in.ID) {
		refuse(w, http.StatusBadRequest, "That is not a note's name.")
		return
	} else if !load(a.notesDir(in.ID+".json"), &e) || e.ID != in.ID {
		refuse(w, http.StatusNotFound, "That note is not there any more. It may have been deleted in another window.")
		return
	}
	e.Text, e.Changed = in.Text, now
	if err := save(a.notesDir(e.ID+".json"), e); err != nil {
		refuse(w, http.StatusInternalServerError, "The note could not be saved. What you wrote is still on this page.")
		return
	}
	say(w, 200, map[string]Entry{"note": e})
}

// moveNote sets a note aside (deleted/), or brings it back from there. Nothing is thrown away.
func (a *App) moveNote(w http.ResponseWriter, r *http.Request, back bool) {
	var in struct {
		ID string `json:"id"`
	}
	if !read(r, &in) || !noteID(in.ID) {
		refuse(w, http.StatusBadRequest, "That is not a note's name.")
		return
	}
	from, to := a.notesDir(in.ID+".json"), a.notesDir("deleted", in.ID+".json")
	if back {
		from, to = to, from
	}
	book.Lock()
	defer book.Unlock()
	var e Entry
	if !load(from, &e) {
		refuse(w, http.StatusNotFound, "That note is not there any more.")
		return
	}
	if err := os.MkdirAll(filepath.Dir(to), 0o700); err == nil {
		err = os.Rename(from, to)
		if err == nil {
			say(w, 200, map[string]Entry{"note": e})
			return
		}
	}
	refuse(w, http.StatusInternalServerError, "The note could not be moved. Nothing changed.")
}

// keepPic takes one picture and gives the name it is kept under: the start of its sum, so the same picture is one file.
func (a *App) keepPic(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Data string `json:"data"`
	}
	// Four letters carry three bytes, and the body has a few of its own.
	limit := int64(picMax)*4/3 + 1024
	b, err := io.ReadAll(io.LimitReader(r.Body, limit+1))
	if int64(len(b)) > limit {
		refuse(w, http.StatusRequestEntityTooLarge, "A picture can be up to 10 MB.")
		return
	}
	if err != nil || json.Unmarshal(b, &in) != nil {
		refuse(w, http.StatusBadRequest, "The picture could not be read.")
		return
	}
	data, err := base64.StdEncoding.DecodeString(in.Data)
	if err != nil {
		refuse(w, http.StatusBadRequest, "The picture could not be read.")
		return
	}
	if len(data) > picMax {
		refuse(w, http.StatusRequestEntityTooLarge, "A picture can be up to 10 MB.")
		return
	}
	kind, ok := picKinds[http.DetectContentType(data)]
	if !ok {
		refuse(w, http.StatusUnsupportedMediaType, "That is not a picture a note takes: PNG, JPEG, GIF or WebP.")
		return
	}
	sum := sha256.Sum256(data)
	name := hex.EncodeToString(sum[:16]) + "." + kind
	book.Lock()
	defer book.Unlock()
	file := a.notesDir("pics", name)
	if _, err := os.Stat(file); err != nil {
		if err = os.MkdirAll(filepath.Dir(file), 0o700); err == nil {
			if err = os.WriteFile(file+".new", data, 0o600); err == nil {
				err = os.Rename(file+".new", file)
			}
		}
		if err != nil {
			refuse(w, http.StatusInternalServerError, "The picture could not be saved.")
			return
		}
	}
	say(w, 200, map[string]string{"name": name})
}

func (a *App) givePic(w http.ResponseWriter, r *http.Request) {
	name := r.URL.Query().Get("name")
	if !picName(name) {
		refuse(w, http.StatusBadRequest, "That is not a picture's name.")
		return
	}
	data, err := os.ReadFile(a.notesDir("pics", name))
	if err != nil {
		refuse(w, http.StatusNotFound, "That picture is not on this computer.")
		return
	}
	kind := "image/" + strings.Replace(name[33:], "jpg", "jpeg", 1)
	say(w, 200, map[string]string{"type": kind, "data": base64.StdEncoding.EncodeToString(data)})
}
