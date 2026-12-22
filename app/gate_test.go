package main

import (
	"bufio"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

// gateApp is the program served for real, with "closed.test" on its list, and a stand-in for the sites themselves:
// whatever is dialled lands at `site`, and every dial is noted.
type gateApp struct {
	*testApp
	front  *httptest.Server
	site   *httptest.Server
	mu     sync.Mutex
	dialed []string
}

func newGateApp(t *testing.T) *gateApp {
	t.Helper()
	g := &gateApp{testApp: newTestApp(t, t.TempDir())}
	g.rule = Rule{V: 1, Sites: []string{"closed.test"}}
	g.site = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		sent, _ := io.ReadAll(r.Body)
		io.WriteString(w, "the site says "+r.URL.Path+string(sent))
	}))
	g.dial = func(addr string) (net.Conn, error) {
		g.mu.Lock()
		g.dialed = append(g.dialed, addr)
		g.mu.Unlock()
		return net.Dial("tcp", g.site.Listener.Addr().String())
	}
	g.front = httptest.NewServer(handler([]byte(page), 47800, "b1", func() {}, g.App))
	t.Cleanup(g.front.Close)
	t.Cleanup(g.site.Close)
	return g
}

// block starts a block of an hour.
func (g *gateApp) block() {
	g.App.mu.Lock()
	g.focus = Focus{Until: g.now.Add(time.Hour).UnixMilli(), Goal: "One step"}
	g.App.mu.Unlock()
}

// connect asks for a tunnel the way a browser does, and gives the status line and the connection.
func (g *gateApp) connect(t *testing.T, to string) (string, net.Conn, *bufio.Reader) {
	t.Helper()
	c, err := net.Dial("tcp", g.front.Listener.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { c.Close() })
	c.SetDeadline(time.Now().Add(5 * time.Second))
	io.WriteString(c, "CONNECT "+to+" HTTP/1.1\r\nHost: "+to+"\r\n\r\n")
	br := bufio.NewReader(c)
	line, err := br.ReadString('\n')
	if err != nil {
		t.Fatalf("CONNECT %s: %v", to, err)
	}
	for {
		if l, err := br.ReadString('\n'); err != nil || l == "\r\n" {
			break
		}
	}
	return strings.TrimSpace(line), c, br
}

func (g *gateApp) dials() int {
	g.mu.Lock()
	defer g.mu.Unlock()
	return len(g.dialed)
}

func TestTheScriptSendsTheListedSitesThroughTheProgramAndNothingElse(t *testing.T) {
	g := newGateApp(t)
	// Windows fetches it, not the panel: it carries no mark.
	w := g.call("GET", "/proxy.pac", "", map[string]string{"X-Deep-Focus-Api": ""})
	body := w.Body.String()
	if w.Code != 200 || !strings.HasPrefix(w.Header().Get("Content-Type"), "application/x-ns-proxy-autoconfig") {
		t.Fatalf("%d %q", w.Code, w.Header().Get("Content-Type"))
	}
	for _, want := range []string{`host = host.toLowerCase().replace(/\.$/, "");`, `function FindProxyForURL(url, host)`, `["closed.test"]`, `"PROXY 127.0.0.1:47800; DIRECT"`, `return "DIRECT"`} {
		if !strings.Contains(body, want) {
			t.Errorf("the script lacks %s:\n%s", want, body)
		}
	}
}

func TestAListedSiteIsRefusedWhileClosedAndLetThroughOtherwise(t *testing.T) {
	g := newGateApp(t)
	// Open: the tunnel is made, and what goes in comes out at the site.
	line, c, br := g.connect(t, "m.closed.test:443")
	if !strings.Contains(line, " 200 ") {
		t.Fatalf("open: %s", line)
	}
	io.WriteString(c, "GET /through HTTP/1.1\r\nHost: m.closed.test\r\n\r\n")
	res, err := http.ReadResponse(br, nil)
	if err != nil {
		t.Fatal(err)
	}
	said, _ := io.ReadAll(res.Body)
	g.mu.Lock()
	first := g.dialed[0]
	g.mu.Unlock()
	if string(said) != "the site says /through" || first != "m.closed.test:443" {
		t.Errorf("through the tunnel: %q, dialled %v", said, g.dialed)
	}
	// A block starts: the tunnel that was open is cut at the next look, and a new one is refused.
	g.block()
	g.Tick()
	c.SetReadDeadline(time.Now().Add(3 * time.Second))
	if _, err := br.ReadByte(); err != io.EOF {
		t.Errorf("the open tunnel after the block began: %v", err)
	}
	before := g.dials()
	if line, _, _ = g.connect(t, "www.closed.test:443"); !strings.Contains(line, " 403 ") || g.dials() != before {
		t.Errorf("closed: %s, dials %d to %d", line, before, g.dials())
	}
}

func TestOnlyTheListedSitesAndTheWebsTwoPortsPass(t *testing.T) {
	g := newGateApp(t)
	for _, to := range []string{"other.test:443", "closed.test:22", "notclosed.test:443", "127.0.0.1:47800", "closed.test.evil.example:443"} {
		if line, _, _ := g.connect(t, to); !strings.Contains(line, " 403 ") {
			t.Errorf("%s: %s", to, line)
		}
	}
	if g.dials() != 0 {
		t.Errorf("dialled: %v", g.dialed)
	}
}

func TestAPlainPageOfAListedSiteGoesToTheClosedPageWhileClosed(t *testing.T) {
	g := newGateApp(t)
	via, _ := url.Parse(g.front.URL)
	client := &http.Client{Transport: &http.Transport{Proxy: http.ProxyURL(via)}, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	res, err := client.Get("http://closed.test/plain")
	if err != nil {
		t.Fatal(err)
	}
	said, _ := io.ReadAll(res.Body)
	res.Body.Close()
	if res.StatusCode != 200 || string(said) != "the site says /plain" {
		t.Errorf("open: %d %q", res.StatusCode, said)
	}
	// What is sent with a plain request arrives whole.
	if res, err = client.Post("http://closed.test/form", "text/plain", strings.NewReader(strings.Repeat("x", 70_000))); err != nil {
		t.Fatal(err)
	}
	said, _ = io.ReadAll(res.Body)
	res.Body.Close()
	if string(said) != "the site says /form"+strings.Repeat("x", 70_000) {
		t.Errorf("a plain request with a body: %d, %d bytes back", res.StatusCode, len(said))
	}
	g.block()
	if res, err = client.Get("http://closed.test/plain"); err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if res.StatusCode != http.StatusTemporaryRedirect || res.Header.Get("Location") != "http://127.0.0.1:47800/closed?site=closed.test" {
		t.Errorf("closed: %d to %q", res.StatusCode, res.Header.Get("Location"))
	}
	if res, err = client.Get("http://other.test/"); err != nil || res.StatusCode != 403 {
		t.Errorf("a site not on the list: %v %v", res, err)
	}
}

func TestTheComputerIsToldOfTheScriptAndAgainWhenTheListChanges(t *testing.T) {
	g := newGateApp(t)
	var told []string
	g.pacSet = func(url, mine string) string {
		told = append(told, url)
		if !strings.HasPrefix(url, mine) || mine != "http://127.0.0.1:47800/proxy.pac" {
			t.Errorf("url %q, mine %q", url, mine)
		}
		return "written"
	}
	g.Tick()
	g.Tick()
	if len(told) != 1 || !strings.HasPrefix(told[0], "http://127.0.0.1:47800/proxy.pac?v=") {
		t.Fatalf("told: %v", told)
	}
	if got := g.state(t).Gate; got != "written" {
		t.Errorf("gate = %q", got)
	}
	// The list changes: the address changes with it, so every browser reads the script anew.
	g.App.mu.Lock()
	g.rule.Sites = []string{"closed.test", "second.test"}
	g.App.mu.Unlock()
	g.Tick()
	if len(told) != 2 || told[1] == told[0] {
		t.Errorf("after the list changed: %v", told)
	}
	// And it is said again every half minute, should the setting have been taken away.
	g.now = g.now.Add(31 * time.Second)
	g.Tick()
	if len(told) != 3 || told[2] != told[1] {
		t.Errorf("half a minute later: %v", told)
	}
}

func TestTheScriptSendsTheCheckHostToTheProgram(t *testing.T) {
	g := newGateApp(t)
	body := g.call("GET", "/proxy.pac", "", map[string]string{"X-Deep-Focus-Api": ""}).Body.String()
	if !strings.Contains(body, `if (host === "check.deepfocus.invalid") return "PROXY 127.0.0.1:47800";`) {
		t.Errorf("the script does not route the check host:\n%s", body)
	}
}

// The gate's word is honest: written (the setting holds), obeyed (a browser read the script lately), proven (a
// browser's request for the check host reached the program).
func TestTheGateSaysWrittenObeyedOrProven(t *testing.T) {
	g := newGateApp(t)
	g.pacSet = func(url, mine string) string { return "written" }
	g.Tick()
	if s := g.state(t); s.Gate != "written" || s.GateSeen != 0 || s.GateProven != 0 {
		t.Fatalf("after the write: %q seen %d proven %d", s.Gate, s.GateSeen, s.GateProven)
	}
	g.call("GET", "/proxy.pac", "", map[string]string{"X-Deep-Focus-Api": ""})
	if s := g.state(t); s.Gate != "obeyed" || s.GateSeen != g.now.UnixMilli() {
		t.Errorf("after a browser read the script: %q seen %d", s.Gate, s.GateSeen)
	}
	g.now = g.now.Add(11 * time.Minute)
	if s := g.state(t); s.Gate != "written" {
		t.Errorf("11 minutes later: %q", s.Gate)
	}
	// A browser asks for the check page through the program, as the script tells it to.
	via, _ := url.Parse(g.front.URL)
	client := &http.Client{Transport: &http.Transport{Proxy: http.ProxyURL(via)}}
	res, err := client.Get("http://check.deepfocus.invalid/")
	if err != nil {
		t.Fatal(err)
	}
	said, _ := io.ReadAll(res.Body)
	res.Body.Close()
	if res.StatusCode != 200 || !strings.Contains(string(said), "This browser obeys CyberFocus") || g.dials() != 0 {
		t.Errorf("the check page: %d %q, dials %d", res.StatusCode, said, g.dials())
	}
	if s := g.state(t); s.Gate != "proven" || s.GateProven != g.now.UnixMilli() {
		t.Errorf("after the check: %q proven %d", s.Gate, s.GateProven)
	}
	// The proof outlives a restart of the program.
	again := newTestApp(t, g.dir)
	again.pacSet = func(url, mine string) string { return "written" }
	again.Tick()
	if s := again.state(t); s.Gate != "proven" {
		t.Errorf("after a restart: %q", s.Gate)
	}
	// A setting that is somebody else's is never called proven.
	again.pacSet = func(url, mine string) string { return "other" }
	again.now = again.now.Add(time.Minute)
	again.Tick()
	if s := again.state(t); s.Gate != "other" {
		t.Errorf("with another script: %q", s.Gate)
	}
}

// A browser that upgrades to https asks for a tunnel to the check host: that proves the script is obeyed too.
func TestATunnelToTheCheckHostProvesTheGate(t *testing.T) {
	g := newGateApp(t)
	g.pacSet = func(url, mine string) string { return "written" }
	g.Tick()
	if line, _, _ := g.connect(t, "check.deepfocus.invalid:443"); !strings.Contains(line, " 403 ") {
		t.Errorf("the tunnel: %s", line)
	}
	if s := g.state(t); s.Gate != "proven" || g.dials() != 0 {
		t.Errorf("after the tunnel: %q, dials %d", s.Gate, g.dials())
	}
}

// The proof does not last forever: it holds for 7 days, and only while the setting stayed the program's since.
func TestTheGatesProofGoesStale(t *testing.T) {
	g := newGateApp(t)
	g.pacSet = func(url, mine string) string { return "written" }
	g.Tick()
	g.connect(t, "check.deepfocus.invalid:443")
	if s := g.state(t); s.Gate != "proven" {
		t.Fatalf("after the check: %q", s.Gate)
	}
	g.now = g.now.Add(7*24*time.Hour - time.Minute)
	g.Tick()
	if s := g.state(t); s.Gate != "proven" {
		t.Errorf("a minute short of 7 days: %q", s.Gate)
	}
	g.now = g.now.Add(2 * time.Minute)
	g.Tick()
	if s := g.state(t); s.Gate != "written" {
		t.Errorf("after 7 days: %q", s.Gate)
	}
}

func TestTheGatesProofIsClearedWhenTheSettingLeaves(t *testing.T) {
	for _, left := range []string{"other", "off", "failed"} {
		g := newGateApp(t)
		state := "written"
		g.pacSet = func(url, mine string) string { return state }
		g.Tick()
		g.connect(t, "check.deepfocus.invalid:443")
		state = left
		g.now = g.now.Add(time.Minute)
		g.Tick()
		state = "written"
		g.now = g.now.Add(time.Minute)
		g.Tick()
		if s := g.state(t); s.Gate != "written" || s.GateProven != 0 {
			t.Errorf("back after %q: %q proven %d", left, s.Gate, s.GateProven)
		}
		if _, err := os.Stat(filepath.Join(g.dir, "gate.json")); err == nil {
			t.Errorf("after %q the proof is still on disk", left)
		}
	}
}

// A proof kept for another script's address (the program on another port) proves nothing for this one.
func TestTheGatesProofIsClearedWhenTheScriptsAddressChanges(t *testing.T) {
	g := newGateApp(t)
	g.pacSet = func(url, mine string) string { return "written" }
	g.Tick()
	g.connect(t, "check.deepfocus.invalid:443")
	again := newTestApp(t, g.dir)
	again.pacSet = func(url, mine string) string { return "written" }
	again.Tick()
	if s := again.state(t); s.Gate != "proven" {
		t.Fatalf("a restart on the same address: %q", s.Gate)
	}
	other, err := newApp(g.dir, 47801, "b1", &fakeSys{}, func() time.Time { return g.now })
	if err != nil {
		t.Fatal(err)
	}
	other.pacSet = func(url, mine string) string { return "written" }
	other.Tick()
	if s := other.now(); s.Gate != "written" || s.GateProven != 0 {
		t.Errorf("on another address: %q proven %d", s.Gate, s.GateProven)
	}
}

// Windows' connection options are written at the first write of a run and when the script's address changed, not at
// every half minute's look.
func TestTheConnectionIsWrittenOnlyWhenTheAddressChanges(t *testing.T) {
	for _, c := range []struct {
		last, url, cur string
		want           bool
	}{
		{"", "u1", "u1", true},   // the first write of this run
		{"u1", "u2", "u1", true}, // the list or the start changed the address
		{"u1", "u1", "", true},   // the plain setting was taken away and is written again
		{"u1", "u1", "u1", false},
	} {
		if got := connDue(c.last, c.url, c.cur); got != c.want {
			t.Errorf("connDue(%q, %q, %q) = %v", c.last, c.url, c.cur, got)
		}
	}
}

// "Automatically detect settings" is switched off while the gate holds; how it was before is kept, once, and put
// back when the gate is taken off.
func TestAutoDetectIsKeptAndPutBack(t *testing.T) {
	keep := filepath.Join(t.TempDir(), "gate-before.json")
	if _, ok := keptFlags(keep); ok {
		t.Fatal("flags kept before any were")
	}
	if err := keepFlags(keep, proxyDirect|proxyAutoDetect); err != nil {
		t.Fatal(err)
	}
	// Later writes find the program's own flags: they never take the place of the first.
	if err := keepFlags(keep, proxyDirect|proxyAutoURL); err != nil {
		t.Fatal(err)
	}
	before, ok := keptFlags(keep)
	if !ok || before != proxyDirect|proxyAutoDetect {
		t.Fatalf("kept %d %v", before, ok)
	}
	if gateFlags&proxyAutoDetect != 0 {
		t.Errorf("auto-detect is on while the gate holds: %d", gateFlags)
	}
	if got := restoreFlags(before); got != proxyDirect|proxyAutoDetect {
		t.Errorf("put back with auto-detect on before: %d", got)
	}
	if got := restoreFlags(proxyDirect); got != proxyDirect {
		t.Errorf("put back with auto-detect off before: %d", got)
	}
}

// The panel's window goes round the gate, so the check page is opened by the program in the default browser.
func TestTheCheckPageOpensInTheDefaultBrowser(t *testing.T) {
	g := newGateApp(t)
	var opened []string
	g.browse = func(u string) error {
		opened = append(opened, u)
		return nil
	}
	if w := g.call("POST", "/api/gate/check", "{}", nil); w.Code != 200 {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	if len(opened) != 1 || opened[0] != "http://check.deepfocus.invalid/" {
		t.Errorf("opened %v", opened)
	}
	if w := g.call("GET", "/api/gate/check", "", nil); w.Code != 405 {
		t.Errorf("GET: %d", w.Code)
	}
	// Without the panel's mark nothing is opened.
	if w := g.call("POST", "/api/gate/check", "{}", map[string]string{"X-Deep-Focus-Api": ""}); w.Code == 200 || len(opened) != 1 {
		t.Errorf("without the mark: %d, opened %v", w.Code, opened)
	}
}
