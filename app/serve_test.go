package main

import (
	"net/http/httptest"
	"os"
	"strconv"
	"strings"
	"testing"
)

const page = "<!doctype html><title>Today · CYBERFOCUS</title>"

func ask(t *testing.T, method, path, host string) *httptest.ResponseRecorder {
	t.Helper()
	return askAs(t, method, path, host, "", func() {})
}

// askAs sends one request, with the mark a newer copy of the program sends when it asks an older one to end.
func askAs(t *testing.T, method, path, host, mark string, quit func()) *httptest.ResponseRecorder {
	t.Helper()
	r := httptest.NewRequest(method, "http://"+host+path, nil)
	r.Host = host
	if mark != "" {
		r.Header.Set("X-Deep-Focus-Quit", mark)
	}
	w := httptest.NewRecorder()
	handler([]byte(page), 47800, "b1", quit, nil).ServeHTTP(w, r)
	return w
}

func TestSaysWhichBuildAnswers(t *testing.T) {
	if got := ask(t, "HEAD", "/", "127.0.0.1:47800").Header().Get("X-Deep-Focus-Build"); got != "b1" {
		t.Errorf("X-Deep-Focus-Build = %q, want b1", got)
	}
}

// A newer copy asks the older one to end. A page elsewhere cannot: a form cannot send the mark,
// and a script that tries is made to ask first, which is refused.
func TestEndsOnlyWhenItsOwnProgramAsks(t *testing.T) {
	ended := 0
	quit := func() { ended++ }
	if w := askAs(t, "POST", "/quit", "127.0.0.1:47800", "1", quit); w.Code != 204 || ended != 1 {
		t.Fatalf("its own program's request = %d, ended %d times", w.Code, ended)
	}
	for _, c := range []struct{ method, host, mark string }{
		{"POST", "127.0.0.1:47800", ""},
		{"OPTIONS", "127.0.0.1:47800", "1"},
		{"GET", "127.0.0.1:47800", "1"},
		{"POST", "evil.example:47800", "1"},
		{"POST", "localhost:47800", "1"},
	} {
		w := askAs(t, c.method, "/quit", c.host, c.mark, quit)
		if w.Code == 204 || ended != 1 || w.Header().Get("Access-Control-Allow-Origin") != "" {
			t.Errorf("%s /quit as %q with mark %q = %d, ended %d times", c.method, c.host, c.mark, w.Code, ended)
		}
	}
}

func TestServesThePanelAtItsOneAddress(t *testing.T) {
	w := ask(t, "GET", "/", "127.0.0.1:47800")
	if w.Code != 200 || w.Body.String() != page {
		t.Fatalf("GET / = %d %q", w.Code, w.Body.String())
	}
	for name, want := range map[string]string{
		"Content-Type":            "text/html; charset=utf-8",
		"Cache-Control":           "no-store",
		"X-Content-Type-Options":  "nosniff",
		"Content-Security-Policy": "frame-ancestors 'none'",
		"X-Deep-Focus":            "1",
	} {
		if got := w.Header().Get(name); got != want {
			t.Errorf("%s = %q, want %q", name, got, want)
		}
	}
	if w := ask(t, "GET", "/?from=dock", "127.0.0.1:47800"); w.Code != 200 {
		t.Errorf("GET /?from=dock = %d", w.Code)
	}
}

func TestHeadAnswersWithoutTheBody(t *testing.T) {
	w := ask(t, "HEAD", "/", "127.0.0.1:47800")
	if w.Code != 200 || w.Body.Len() != 0 || w.Header().Get("X-Deep-Focus") != "1" {
		t.Fatalf("HEAD / = %d, %d bytes, mark %q", w.Code, w.Body.Len(), w.Header().Get("X-Deep-Focus"))
	}
}

// The browser keeps the lines per address, so the other name for this computer is sent to the one address.
func TestSendsLocalhostToTheOneAddress(t *testing.T) {
	w := ask(t, "GET", "/", "localhost:47800")
	if w.Code != 307 || w.Header().Get("Location") != "http://127.0.0.1:47800/" {
		t.Fatalf("GET / as localhost = %d to %q", w.Code, w.Header().Get("Location"))
	}
}

// A page elsewhere can point a name of its own at 127.0.0.1. It gets nothing.
func TestRefusesEveryOtherName(t *testing.T) {
	for _, host := range []string{"evil.example:47800", "127.0.0.1:1", "127.0.0.1", "[::1]:47800", ""} {
		w := ask(t, "GET", "/", host)
		if w.Code != 403 || strings.Contains(w.Body.String(), "CYBERFOCUS</title>") {
			t.Errorf("GET / as %q = %d %q", host, w.Code, w.Body.String())
		}
	}
}

func TestKnowsOnlyTheOnePage(t *testing.T) {
	for _, path := range []string{"/index.html", "/panel.html", "/state", "//", "/a/../"} {
		if w := ask(t, "GET", path, "127.0.0.1:47800"); w.Code != 404 {
			t.Errorf("GET %s = %d", path, w.Code)
		}
	}
}

func TestOnlyReads(t *testing.T) {
	for _, method := range []string{"POST", "PUT", "DELETE", "PATCH", "OPTIONS"} {
		w := ask(t, method, "/", "127.0.0.1:47800")
		if w.Code != 405 || w.Header().Get("Allow") != "GET, HEAD" {
			t.Errorf("%s / = %d, Allow %q", method, w.Code, w.Header().Get("Allow"))
		}
	}
}

// The panel's link from the copy on disk leads to this program's address. Both hold the number.
func TestThePanelKnowsTheSamePort(t *testing.T) {
	src, err := os.ReadFile("../panel/src/state/carry.ts")
	if err != nil {
		t.Fatal(err)
	}
	want := `APP_URL = "http://127.0.0.1:` + strconv.Itoa(Port) + `/"`
	if !strings.Contains(string(src), want) {
		t.Errorf("carry.ts does not hold %s", want)
	}
}

// The check-in's small window asks for the page at an address of its own, and gets the same page.
func TestGivesThePageToTheCheckinWindow(t *testing.T) {
	w := ask(t, "GET", "/checkin", "127.0.0.1:47800")
	if w.Code != 200 || w.Body.String() != ask(t, "GET", "/", "127.0.0.1:47800").Body.String() {
		t.Errorf("/checkin = %d, %d bytes", w.Code, w.Body.Len())
	}
	if w = ask(t, "GET", "/checkins", "127.0.0.1:47800"); w.Code != 404 {
		t.Errorf("/checkins = %d", w.Code)
	}
}
