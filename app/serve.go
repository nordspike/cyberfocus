package main

import (
	"net/http"
	"strconv"
	"sync/atomic"
)

// handler serves the one page to this computer, under its one address, and nothing else.
// build names this copy of the program, and quit ends it when a newer copy asks.
// api answers the program's own routes (app.go); without one there is the page only.
func handler(page []byte, port int, build string, quit func(), api http.Handler) http.Handler {
	at := strconv.Itoa(port)
	home := "127.0.0.1:" + at
	// How often the page was given to a window of the panel's own, which asks with a mark (window.go): a start that
	// asked for a window sees by it that the window shows the page. A browser's tab has no mark and is not counted.
	var given atomic.Int64
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Deep-Focus", "1")
		h.Set("X-Deep-Focus-Build", build)
		h.Set("X-Deep-Focus-Built", built)
		h.Set("X-Deep-Focus-Shown", strconv.FormatInt(given.Load(), 10))
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Cache-Control", "no-store")
		switch {
		case api != nil && isGate(r, home):
			// A browser asks for a listed site through the program (gate.go).
			api.ServeHTTP(w, r)
		case r.Host == "localhost:"+at:
			// The browser keeps the lines per address, so there is one address only.
			http.Redirect(w, r, "http://"+home+"/", http.StatusTemporaryRedirect)
		case r.Host != home:
			// A page elsewhere can point a name of its own at 127.0.0.1. It gets nothing.
			http.Error(w, "CYBERFOCUS answers on this computer only.", http.StatusForbidden)
		case r.URL.Path == "/quit" && r.Method == http.MethodPost && r.Header.Get("X-Deep-Focus-Quit") == "1":
			// A newer copy of the program asks this one to make way. A page in the browser cannot:
			// a form cannot send the mark, and a script that sets it must ask leave first, which nothing here gives.
			w.WriteHeader(http.StatusNoContent)
			quit()
		case api != nil && isApi(r.URL.Path):
			api.ServeHTTP(w, r)
		case r.URL.Path != "/" && r.URL.Path != "/checkin": // the check-in's small window shows the same page
			http.NotFound(w, r)
		case r.Method != http.MethodGet && r.Method != http.MethodHead:
			h.Set("Allow", "GET, HEAD")
			http.Error(w, "The panel is read, nothing else.", http.StatusMethodNotAllowed)
		default:
			h.Set("Content-Type", "text/html; charset=utf-8")
			h.Set("Content-Security-Policy", "frame-ancestors 'none'")
			h.Set("Content-Length", strconv.Itoa(len(page)))
			if r.Method == http.MethodGet {
				if q := r.URL.RawQuery; q == "window" || q == "app" {
					given.Add(1)
				}
				w.Write(page)
			}
		}
	})
}
