package main

import (
	"crypto/ed25519"
	"crypto/sha256"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"deepfocus/rel"
)

// Updates from afar. An installed copy asks one private GitHub repo for its newest release, with a read-only token
// typed in once. It takes the file only when the release is signed with the key whose public half this build carries,
// is newer than what runs, and the file is the one that was signed. The new copy then takes this one's place
// the way any newer copy does (main.go).

// update.pub holds the public half of the signing key, and may hold the offline spare's on a second line.
// Empty: this build takes no updates.
//
//go:embed update.pub
var updatePub string

// built is when this copy was built, Unix seconds. The build script writes it.
var built string

const (
	updateAPI  = "https://api.github.com"
	updateRepo = "nordspike/cyberfocus"
	updateMax  = 64 << 20
)

type updSaved struct {
	Token string `json:"token,omitempty"`
	Made  int64  `json:"made,omitempty"`  // the newest release taken: an older one is never put back
	Tried string `json:"tried,omitempty"` // the release last started: one that did not take over is not started every hour
}

type updOut struct {
	Can     bool   `json:"can"`
	Why     string `json:"why"` // why not, when it cannot
	Repo    string `json:"repo"`
	Token   bool   `json:"token"`
	Checked int64  `json:"checked"`
	Said    string `json:"said"`
	Newest  bool   `json:"newest"` // the last check found this copy to be the newest release
}

type Updater struct {
	api, repo string
	key       ed25519.PublicKey
	// The offline spare's public half, from update.pub's second line: a release signed with it is taken too.
	spare     []ed25519.PublicKey
	home, ext string // where the copies live; "" when this copy is not installed, and then it takes none
	sum       string // this copy's file, in full
	built     int64
	file      string
	client    *http.Client
	run       func(path string) error
	clock     func() time.Time

	work    sync.Mutex // one check at a time
	mu      sync.Mutex
	saved   updSaved
	checked int64
	said    string
}

func newUpdater(file string, key ed25519.PublicKey, home, ext, sum string, built int64, run func(string) error, clock func() time.Time) *Updater {
	u := &Updater{api: updateAPI, repo: updateRepo, key: key, home: home, ext: ext, sum: sum, built: built, file: file, run: run, clock: clock}
	u.client = &http.Client{Timeout: 5 * time.Minute, CheckRedirect: func(req *http.Request, via []*http.Request) error {
		if len(via) >= 5 {
			return errors.New("too many redirects")
		}
		// The token is for GitHub's own address, asked the way it was first asked (https). The file comes from a store
		// elsewhere, which is never shown it; nor is a plain connection.
		if req.URL.Host != via[0].URL.Host || req.URL.Scheme != via[0].URL.Scheme {
			req.Header.Del("Authorization")
		}
		return nil
	}}
	load(file, &u.saved)
	return u
}

func (u *Updater) cannot() string {
	switch {
	case len(u.key) == 0:
		return "This copy was built without a signing key, so it takes no updates."
	case u.home == "":
		return "Updates reach a copy installed on Windows. This one runs from where it was put."
	}
	return ""
}

func (u *Updater) State() updOut {
	u.mu.Lock()
	defer u.mu.Unlock()
	why := u.cannot()
	return updOut{Can: why == "", Why: why, Repo: u.repo, Token: u.saved.Token != "", Checked: u.checked, Said: u.said, Newest: u.said == saidNewest}
}

// SetToken keeps the token in a file only its owner reads. It is never given back.
func (u *Updater) SetToken(token string) error {
	token = strings.TrimSpace(token)
	if len(token) > 300 || strings.ContainsAny(token, " \t\r\n\"\\") {
		return errors.New("that is not a token")
	}
	u.mu.Lock()
	defer u.mu.Unlock()
	old := u.saved.Token
	u.saved.Token = token
	if err := save(u.file, u.saved); err != nil {
		u.saved.Token = old
		return err
	}
	// What the last check said held for the token it was asked with.
	u.said, u.checked = "", 0
	return nil
}

// Check asks for the newest release and takes it when it should, and says in a sentence what came of it.
func (u *Updater) Check() string {
	if !u.work.TryLock() {
		return "A check is running."
	}
	defer u.work.Unlock()
	said := u.check()
	u.mu.Lock()
	u.checked, u.said = u.clock().UnixMilli(), said
	u.mu.Unlock()
	return said
}

func short(err error) string {
	s := err.Error()
	if len(s) > 160 {
		s = s[:160]
	}
	return s
}

var errOther = errors.New("the file is another than the one signed")

// What a check says when the release there is this very copy. The panel is told so outright as well.
const saidNewest = "This is the newest release."

func (u *Updater) check() string {
	if why := u.cannot(); why != "" {
		return why
	}
	u.mu.Lock()
	saved := u.saved
	u.mu.Unlock()
	if saved.Token == "" {
		return "No token yet, so nothing is asked."
	}
	res, err := u.get("/repos/"+u.repo+"/releases/latest", "application/vnd.github+json", saved.Token)
	if err != nil {
		return "GitHub could not be reached: " + short(err) + "."
	}
	defer res.Body.Close()
	switch res.StatusCode {
	case http.StatusOK:
	case http.StatusUnauthorized, http.StatusForbidden:
		return "GitHub refused the token."
	case http.StatusNotFound:
		return "No release was found. The token may not reach the repo."
	default:
		return fmt.Sprintf("GitHub answered %d.", res.StatusCode)
	}
	var latest struct {
		Body   string `json:"body"`
		Assets []struct {
			ID   int64  `json:"id"`
			Name string `json:"name"`
			Size int64  `json:"size"`
		} `json:"assets"`
	}
	if err := json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&latest); err != nil {
		return "GitHub's answer could not be read."
	}
	m, err := rel.ReadAny(latest.Body, append([]ed25519.PublicKey{u.key}, u.spare...))
	switch {
	case err != nil:
		return "The newest release is not signed with your key. Nothing was taken."
	case m.Sha256 == u.sum:
		return saidNewest
	case m.Sha256 == saved.Tried:
		return "The newest release did not start here, so this copy stays. The one after it will be tried."
	case m.Made <= u.built || m.Made <= saved.Made:
		return "The release there is older than this copy. Nothing was taken."
	case m.Size > updateMax:
		return "The release is too large to be this program. Nothing was taken."
	}
	var id int64
	for _, a := range latest.Assets {
		if a.Name == m.File && a.Size == m.Size {
			id = a.ID
		}
	}
	if id == 0 {
		return "The release does not hold the file it names. Nothing was taken."
	}
	at := filepath.Join(u.home, copyName+m.Sha256[:12]+u.ext)
	if err := u.fetch(id, saved.Token, m, at); errors.Is(err, errOther) {
		return "The file did not match its signature. Nothing was taken."
	} else if err != nil {
		return "The file could not be fetched: " + short(err) + "."
	}
	u.mu.Lock()
	made, tried := u.saved.Made, u.saved.Tried
	u.saved.Made, u.saved.Tried = m.Made, m.Sha256
	err = save(u.file, u.saved)
	if err != nil {
		u.saved.Made, u.saved.Tried = made, tried
	}
	u.mu.Unlock()
	if err != nil {
		os.Remove(at)
		return "The update could not be noted on disk, so it was not started."
	}
	if err := u.run(at); err != nil {
		// Nothing started, so nothing was tried: the next check takes the release again.
		u.mu.Lock()
		u.saved.Made, u.saved.Tried = made, tried
		save(u.file, u.saved)
		u.mu.Unlock()
		return "The new copy could not be started: " + short(err) + "."
	}
	return "Updated at " + u.clock().Format("15:04") + ". The new copy is taking over."
}

func (u *Updater) get(path, accept, token string) (*http.Response, error) {
	req, err := http.NewRequest(http.MethodGet, u.api+path, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Accept", accept)
	req.Header.Set("X-GitHub-Api-Version", "2022-11-28")
	req.Header.Set("User-Agent", "DeepFocus")
	return u.client.Do(req)
}

// fetch writes the release's file beside the copy that runs, and keeps it only when it is the file that was signed.
func (u *Updater) fetch(id int64, token string, m rel.Manifest, at string) error {
	res, err := u.get(fmt.Sprintf("/repos/%s/releases/assets/%d", u.repo, id), "application/octet-stream", token)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return fmt.Errorf("GitHub answered %d for the file", res.StatusCode)
	}
	part := at + ".part"
	out, err := os.OpenFile(part, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o755)
	if err != nil {
		return err
	}
	sum := sha256.New()
	n, err := io.Copy(io.MultiWriter(out, sum), io.LimitReader(res.Body, m.Size+1))
	if cerr := out.Close(); err == nil {
		err = cerr
	}
	if err == nil && (n != m.Size || hex.EncodeToString(sum.Sum(nil)) != m.Sha256) {
		err = errOther
	}
	if err == nil {
		err = os.Rename(part, at)
	}
	if err != nil {
		os.Remove(part)
	}
	return err
}

func (a *App) setUpdate(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Token *string `json:"token"`
		Check bool    `json:"check"`
	}
	if a.upd == nil {
		refuse(w, http.StatusConflict, "This copy takes no updates.")
		return
	}
	if !read(r, &in) {
		refuse(w, http.StatusBadRequest, "The request could not be read.")
		return
	}
	if in.Token != nil {
		if err := a.upd.SetToken(*in.Token); err != nil {
			refuse(w, http.StatusBadRequest, "The token could not be kept: "+err.Error()+".")
			return
		}
	}
	if in.Check {
		a.note("Update check: " + a.upd.Check())
	}
	say(w, 200, a.system())
}
