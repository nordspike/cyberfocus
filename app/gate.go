package main

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"
)

// The gate closes the listed sites in every browser, with no extension. The computer is given a proxy script
// (/proxy.pac) that sends the listed sites, and only those, through this program. While nothing is closed the
// program passes them on untouched; while the rule closes, it refuses them and cuts what was open.
// It sees a site's name and port, never an address within it, and never what is sent: that stays encrypted.
// When the program does not run, the script's "DIRECT" lets everything through: the gate fails open.

const (
	gateEvery = 30 * time.Second
	// The check host is a name that exists nowhere. Only a browser that obeys the script reaches it: at the program.
	checkHost = "check.deepfocus.invalid"
	// A browser that read the script this lately obeys it.
	gateFresh = 10 * time.Minute
	// A browser's proof holds this long, and only while the setting stayed the program's since.
	gateProofFor = 7 * 24 * time.Hour
)

// pac is the script: the listed sites and their sub-names go through the program, everything else direct.
func pac(sites []string, port int) string {
	if sites == nil {
		sites = []string{}
	}
	list, _ := json.Marshal(sites)
	return `function FindProxyForURL(url, host) {
  var sites = ` + string(list) + `;
  host = host.toLowerCase().replace(/\.$/, "");
  if (host === "` + checkHost + `") return "PROXY 127.0.0.1:` + strconv.Itoa(port) + `";
  for (var i = 0; i < sites.length; i++) {
    var s = sites[i];
    if (host === s || host.slice(-(s.length + 1)) === "." + s) return "PROXY 127.0.0.1:` + strconv.Itoa(port) + `; DIRECT";
  }
  return "DIRECT";
}
`
}

func (a *App) givePAC(w http.ResponseWriter) {
	now := a.clock()
	a.mu.Lock()
	a.gateSeen = now
	a.mu.Unlock()
	_, rule, _ := a.closed(now)
	w.Header().Set("Content-Type", "application/x-ns-proxy-autoconfig")
	io.WriteString(w, pac(rule.Sites, a.port))
}

// isGate says a request asks the program to pass it on, as a browser asks a proxy.
func isGate(r *http.Request, home string) bool {
	return r.Method == http.MethodConnect || (r.URL.Host != "" && r.URL.Host != home && r.Host != home)
}

// gate passes one request for a listed site on, or refuses it. Nothing but a listed site on the web's two ports
// is ever dialled, so the program is no way out for anything else.
func (a *App) gate(w http.ResponseWriter, r *http.Request) {
	tunnel := r.Method == http.MethodConnect
	host, port := r.URL.Hostname(), r.URL.Port()
	if !tunnel && port == "" {
		port = "80"
	}
	if strings.EqualFold(strings.TrimSuffix(host, "."), checkHost) {
		a.prove(w, tunnel)
		return
	}
	c, rule, _ := a.closed(a.clock())
	site := siteOf(host, rule.Sites)
	if site == "" || (port != "443" && port != "80") || (!tunnel && r.URL.Scheme != "http") {
		http.Error(w, "CYBERFOCUS passes on the listed sites only.", http.StatusForbidden)
		return
	}
	if c.On {
		if tunnel {
			http.Error(w, site+" is closed by CYBERFOCUS.", http.StatusForbidden)
			return
		}
		http.Redirect(w, r, "http://127.0.0.1:"+strconv.Itoa(a.port)+"/closed?site="+site, http.StatusTemporaryRedirect)
		return
	}
	hj, ok := w.(http.Hijacker)
	if !ok {
		http.Error(w, "CYBERFOCUS could not pass this on.", http.StatusInternalServerError)
		return
	}
	up, err := a.dial(net.JoinHostPort(host, port))
	if err != nil {
		http.Error(w, "CYBERFOCUS could not reach "+site+".", http.StatusBadGateway)
		return
	}
	for _, h := range []string{"X-Deep-Focus", "X-Deep-Focus-Build", "X-Deep-Focus-Built", "X-Deep-Focus-Shown"} {
		w.Header().Del(h)
	}
	if !tunnel {
		// One plain request, sent on whole before the line is taken over, and the line is closed after its answer.
		r.Header.Set("Connection", "close")
		r.Header.Del("Proxy-Connection")
		if r.Write(up) != nil {
			up.Close()
			http.Error(w, "CYBERFOCUS could not reach "+site+".", http.StatusBadGateway)
			return
		}
	}
	down, buf, err := hj.Hijack()
	if err != nil {
		up.Close()
		return
	}
	if tunnel {
		io.WriteString(down, "HTTP/1.1 200 Connection established\r\n\r\n")
	}
	pair := [2]net.Conn{down, up}
	a.mu.Lock()
	a.tunnels[pair] = struct{}{}
	a.mu.Unlock()
	end := func() {
		down.Close()
		up.Close()
		a.mu.Lock()
		delete(a.tunnels, pair)
		a.mu.Unlock()
	}
	go func() {
		io.Copy(up, buf)
		end()
	}()
	go func() {
		io.Copy(down, up)
		end()
	}()
}

// gateLook is the gate's part of every look: while the rule closes, what was open through the program is cut;
// and the computer is told of the script, at once when the list changed and every half minute otherwise.
func (a *App) gateLook(now time.Time, c Closed, rule Rule) {
	mine := a.pacHome()
	sum := sha256.Sum256([]byte(strings.Join(rule.Sites, "\n")))
	// The mark changes with the list and with every start of the program, so a browser that asked for the script
	// while the program did not run reads it anew.
	url := mine + "?v=" + hex.EncodeToString(sum[:4]) + strconv.FormatInt(a.started.Unix()%100000, 10)
	a.mu.Lock()
	var cut [][2]net.Conn
	if c.On {
		for pair := range a.tunnels {
			cut = append(cut, pair)
		}
	}
	due := url != a.gateURL || now.Sub(a.gateAt) >= gateEvery
	a.mu.Unlock()
	for _, pair := range cut {
		pair[0].Close()
		pair[1].Close()
	}
	if !due {
		return
	}
	state := a.pacSet(url, mine)
	a.mu.Lock()
	a.gateURL, a.gateAt, a.gateState = url, now, state
	// The setting left the program (another script, switched off, not written): what was proven before proves nothing now.
	drop := state != "written" && !a.gateProof.IsZero()
	if drop {
		a.gateProof = time.Time{}
	}
	a.mu.Unlock()
	if drop {
		a.dropProof()
	}
}

// dropProof forgets the gate's proof on disk.
func (a *App) dropProof() {
	if err := os.Remove(filepath.Join(a.dir, "gate.json")); err != nil && !os.IsNotExist(err) {
		a.note("The gate's old proof could not be thrown away: " + err.Error())
	}
}

// pacHome is the script's address without its mark: a proof holds for this address alone.
func (a *App) pacHome() string { return "http://127.0.0.1:" + strconv.Itoa(a.port) + "/proxy.pac" }

// gateWord is the gate's state as the panel shows it. While the setting is the program's, it is "proven" while a
// browser's request for the check host arrived in the last 7 days, "obeyed" while a browser read the script lately,
// and "written" else.
func gateWord(state string, seen, proof, now time.Time) string {
	switch {
	case state != "written":
		return state
	case !proof.IsZero() && now.Sub(proof) < gateProofFor:
		return "proven"
	case !seen.IsZero() && now.Sub(seen) < gateFresh:
		return "obeyed"
	}
	return "written"
}

// gateProofFile is gate.json: when the check host was last reached, and for which script's address.
type gateProofFile struct {
	Proven int64  `json:"proven"`
	PAC    string `json:"pac"`
}

// openCheck opens the check page in this person's default browser: the panel's own window goes round the gate
// (--no-proxy-server), so a link followed there would prove nothing. Only this one address is ever opened.
func (a *App) openCheck(w http.ResponseWriter) {
	if err := a.browse("http://" + checkHost + "/"); err != nil {
		refuse(w, http.StatusInternalServerError, "The browser could not be opened: "+err.Error())
		return
	}
	say(w, 200, map[string]bool{"opened": true})
}

// browseDefault opens an address the way a double-click on a link does: in the default browser.
func browseDefault(url string) error {
	switch runtime.GOOS {
	case "windows":
		return exec.Command("rundll32", "url.dll,FileProtocolHandler", url).Run()
	case "darwin":
		return exec.Command("open", url).Run()
	}
	return exec.Command("xdg-open", url).Run()
}

// prove answers a browser's request for the check host: it reached the program, so it obeys the script.
// The proof is kept on disk. A tunnel (a browser that tried https first) proves it as well, and is refused.
func (a *App) prove(w http.ResponseWriter, tunnel bool) {
	now := a.clock()
	a.mu.Lock()
	a.gateProof = now
	a.mu.Unlock()
	if err := save(filepath.Join(a.dir, "gate.json"), gateProofFile{now.UnixMilli(), a.pacHome()}); err != nil {
		a.note("The gate's proof could not be kept: " + err.Error())
	}
	if tunnel {
		http.Error(w, "CYBERFOCUS heard this browser. Open http://"+checkHost+"/ to see the page.", http.StatusForbidden)
		return
	}
	h := w.Header()
	h.Set("Content-Type", "text/html; charset=utf-8")
	h.Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'")
	io.WriteString(w, `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Checked · CYBERFOCUS</title>
<style>html{background:#000;color:#fff;font:1.125rem/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
body{margin:0;min-height:100vh;display:grid;place-items:center}main{max-width:34rem;padding:2rem}
h1{font-size:2rem;line-height:1.2;margin:0 0 .5rem}p{color:#a3a3a3}</style></head><body><main>
<h1>This browser obeys CYBERFOCUS</h1>
<p>The listed sites close in it. Close this tab; CYBERFOCUS shows the gate as proven.</p>
</main></body></html>
`)
}

// Windows' own connection options (gate_windows.go), kept here so the choices are tested on every computer.
// The flags are INTERNET_PER_CONN_FLAGS: direct, through a script, and "Automatically detect settings".
const (
	proxyDirect     uint32 = 1
	proxyAutoURL    uint32 = 4
	proxyAutoDetect uint32 = 8
)

// connDue says whether the connection's own options are written, and Windows told to read them again: at the first
// write of this run (last is empty), when the script's address changed, and when the plain setting was taken away.
func connDue(last, url, cur string) bool { return last != url || cur != url }

// gateFlags is what the gate writes: direct, with the script. Auto-detect is off, as it can outrank the script.
const gateFlags = proxyDirect | proxyAutoURL

// restoreFlags is what is written when the gate is taken off: direct, and auto-detect as it was before the gate.
func restoreFlags(before uint32) uint32 { return proxyDirect | before&proxyAutoDetect }

// keepFlags keeps the connection's flags as they were before the gate first wrote its own. It keeps them once:
// a file already there holds the earlier state, and the flags read later are the program's.
func keepFlags(path string, flags uint32) error {
	if _, err := os.Stat(path); err == nil {
		return nil
	}
	return save(path, map[string]uint32{"flags": flags})
}

// keptFlags reads what keepFlags kept; ok is false when nothing was.
func keptFlags(path string) (uint32, bool) {
	var kept struct{ Flags *uint32 }
	if !load(path, &kept) || kept.Flags == nil {
		return 0, false
	}
	return *kept.Flags, true
}
