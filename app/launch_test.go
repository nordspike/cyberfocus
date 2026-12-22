package main

import (
	"errors"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"
)

func home(port int) string { return "http://127.0.0.1:" + strconv.Itoa(port) + "/" }

// serving puts the panel's own handler behind a real listener on this computer. Port 0 takes any free one.
func serving(t *testing.T, port int, build string) (int, *http.Server) {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:"+strconv.Itoa(port))
	if err != nil {
		t.Fatal(err)
	}
	port = ln.Addr().(*net.TCPAddr).Port
	srv := &http.Server{}
	srv.Handler = handler([]byte(page), port, build, func() { go srv.Close() }, nil)
	go srv.Serve(ln)
	t.Cleanup(func() { srv.Close() })
	return port, srv
}

func freePort(t *testing.T) int {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	return ln.Addr().(*net.TCPAddr).Port
}

func portOf(t *testing.T, raw string) int {
	t.Helper()
	u, err := url.Parse(raw)
	if err != nil {
		t.Fatal(err)
	}
	port, err := strconv.Atoi(u.Port())
	if err != nil {
		t.Fatal(err)
	}
	return port
}

// before8Dec is the copy that knew no request to end: it answers as Deep Focus and names no build.
func before8Dec() *httptest.Server {
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Deep-Focus", "1")
		if r.URL.Path != "/" {
			http.NotFound(w, r)
		}
	}))
}

func TestLookTellsWhoAnswers(t *testing.T) {
	port, srv := serving(t, 0, "b1")
	if who, build := look(home(port)); who != up || build != "b1" {
		t.Errorf("Deep Focus runs: look = %d %q", who, build)
	}
	srv.Close()
	if who, _ := look(home(port)); who != down {
		t.Errorf("nothing runs: look = %d", who)
	}
	other := httptest.NewServer(http.NotFoundHandler())
	defer other.Close()
	if who, _ := look(other.URL + "/"); who != foreign {
		t.Errorf("another program answers: look = %d", who)
	}
}

// ready is what a double-click does before the browser opens.
func TestReady(t *testing.T) {
	started := 0
	starts := func(build string) func(int) error {
		return func(port int) error {
			started++
			serving(t, port, build)
			return nil
		}
	}
	never := func(int) error {
		started++
		return errors.New("must not start")
	}

	t.Run("nothing runs: it starts the server", func(t *testing.T) {
		started = 0
		port := freePort(t)
		if err := ready(home(port), port, "new", starts("new")); err != nil || started != 1 {
			t.Fatalf("err %v, started %d times", err, started)
		}
		if who, build := look(home(port)); who != up || build != "new" {
			t.Errorf("afterwards look = %d %q", who, build)
		}
	})

	t.Run("this build runs: it is left alone", func(t *testing.T) {
		started = 0
		port, _ := serving(t, 0, "new")
		if err := ready(home(port), port, "new", never); err != nil || started != 0 {
			t.Fatalf("err %v, started %d times", err, started)
		}
	})

	t.Run("an older build runs: the new one takes its place", func(t *testing.T) {
		started = 0
		port, _ := serving(t, 0, "old")
		if err := ready(home(port), port, "new", starts("new")); err != nil || started != 1 {
			t.Fatalf("err %v, started %d times", err, started)
		}
		if who, build := look(home(port)); who != up || build != "new" {
			t.Errorf("afterwards look = %d %q", who, build)
		}
	})

	t.Run("an older build that cannot be asked stays, and is named", func(t *testing.T) {
		started = 0
		was := makeWay
		makeWay = 300 * time.Millisecond
		defer func() { makeWay = was }()
		old := before8Dec()
		defer old.Close()
		err := ready(old.URL+"/", portOf(t, old.URL), "new", never)
		if err == nil || !strings.Contains(err.Error(), "older Deep Focus") || started != 0 {
			t.Fatalf("err %v, started %d times", err, started)
		}
		if who, _ := look(old.URL + "/"); who != up {
			t.Errorf("the older copy is gone: look = %d", who)
		}
	})

	t.Run("another program holds the port: it says so", func(t *testing.T) {
		started = 0
		other := httptest.NewServer(http.NotFoundHandler())
		defer other.Close()
		err := ready(other.URL+"/", portOf(t, other.URL), "new", never)
		if err == nil || !strings.Contains(err.Error(), "taken by another program") || started != 0 {
			t.Fatalf("err %v, started %d times", err, started)
		}
	})
}

// Two quick double-clicks start two servers, and the second finds the port taken.
// It must end without a dialog: the panel is open and nothing is wrong.
func TestTheServerItStartsPutsNothingOnTheScreen(t *testing.T) {
	if got := strings.Join(childArgs(47800), " "); got != "-serve -port 47800 -no-open" {
		t.Errorf("the server is started with %q", got)
	}
}

// The whole road once, with two real copies of the program: the one started last serves.
// Nothing is put on the screen, and the server is ended the way a newer copy ends it.
func TestANewerCopyTakesTheOlderOnesPlace(t *testing.T) {
	if testing.Short() {
		t.Skip("builds the program twice")
	}
	gobin, err := exec.LookPath("go")
	if err != nil {
		t.Skip("no go command to build the two copies with")
	}
	dir := t.TempDir()
	build := func(name string, flags ...string) string {
		out := filepath.Join(dir, name)
		args := append(append([]string{"build"}, flags...), "-o", out, ".")
		if said, err := exec.Command(gobin, args...).CombinedOutput(); err != nil {
			t.Fatalf("go build: %v\n%s", err, said)
		}
		return out
	}
	older, newer := build("older"), build("newer", "-ldflags=-s -w")
	port := freePort(t)
	// A folder of its own: a test never opens this person's rule or record.
	data := filepath.Join(dir, "data")
	at := home(port)
	t.Cleanup(func() { retire(at) })
	open := func(copy string) {
		t.Helper()
		if said, err := exec.Command(copy, "-no-open", "-port", strconv.Itoa(port), "-data", data).CombinedOutput(); err != nil {
			t.Fatalf("%s: %v\n%s", filepath.Base(copy), err, said)
		}
	}

	open(older)
	who, first := look(at)
	if who != up || first == "" {
		t.Fatalf("after the first start: look = %d %q", who, first)
	}
	if _, err := os.Stat(filepath.Join(data, "extension", "manifest.json")); err != nil {
		t.Errorf("the server it started did not use the folder it was given: %v", err)
	}
	open(older)
	if _, again := look(at); again != first {
		t.Errorf("the same copy opened again: build %q, was %q", again, first)
	}
	open(newer)
	who, second := look(at)
	if who != up || second == "" || second == first {
		t.Fatalf("after the newer copy's start: look = %d %q, the older was %q", who, second, first)
	}
	if !retire(at) {
		t.Fatal("the server did not end when its own program asked")
	}
}

// For half a minute after an update the copy before it is still the one named as current, and the download hands over
// to it. Started then, it must leave the copy built after it serving: a start never puts a computer back a release.
func TestAStartLeavesACopyBuiltAfterItServing(t *testing.T) {
	quits := 0
	after := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/quit" {
			quits++
		}
		w.Header().Set("X-Deep-Focus", "1")
		w.Header().Set("X-Deep-Focus-Build", "after")
		w.Header().Set("X-Deep-Focus-Built", "1797000600")
	}))
	defer after.Close()
	was := built
	built = "1797000000"
	defer func() { built = was }()
	never := func(int) error { t.Error("it started a server of its own"); return nil }
	if err := ready(after.URL+"/", portOf(t, after.URL), "before", never); err != nil || quits != 0 {
		t.Errorf("err %v, asked it to end %d times", err, quits)
	}
}

func TestTheServerSaysWhenItWasBuilt(t *testing.T) {
	was := built
	built = "1797000600"
	defer func() { built = was }()
	if got := ask(t, "HEAD", "/", "127.0.0.1:47800").Header().Get("X-Deep-Focus-Built"); got != "1797000600" {
		t.Errorf("X-Deep-Focus-Built = %q", got)
	}
}
