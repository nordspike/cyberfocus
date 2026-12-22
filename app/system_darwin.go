package main

import (
	"bufio"
	"bytes"
	"context"
	"os/exec"
	"strconv"
	"strings"
	"syscall"
	"time"
)

// The Mac's answers, all without a permission: the front app from lsappinfo, the idle time from ioreg.
// Window titles need the Accessibility switch, so they are left out; the extension gives a browser's titles.

type mac struct{ boot int64 }

func newSystem() System { return &mac{} }

// helperWait is how long one of the system's helpers may take. One that hangs is ended and that look is skipped,
// so the record's lock is never held for long.
var helperWait = 5 * time.Second

func output(name string, args ...string) ([]byte, error) {
	ctx, cancel := context.WithTimeout(context.Background(), helperWait)
	defer cancel()
	cmd := exec.CommandContext(ctx, name, args...)
	cmd.WaitDelay = time.Second
	return cmd.Output()
}

// field reads one value from lsappinfo's lines: "LSDisplayName"="Notes" or "pid"=123.
func field(out []byte, key string) string {
	for _, raw := range strings.Split(string(out), "\n") {
		if rest, ok := strings.CutPrefix(strings.TrimSpace(raw), `"`+key+`"=`); ok {
			return strings.Trim(rest, `"`)
		}
	}
	return ""
}

func (*mac) Front() (Front, error) {
	asn, err := output("lsappinfo", "front")
	if err != nil {
		return Front{}, err
	}
	id := strings.TrimSpace(string(asn))
	if !strings.HasPrefix(id, "ASN:") {
		return Front{}, nil // nothing in front: the login window
	}
	out, err := output("lsappinfo", "info", "-only", "name,bundleID,pid", id)
	if err != nil {
		return Front{}, err
	}
	f := Front{Name: field(out, "LSDisplayName"), ID: field(out, "CFBundleIdentifier")}
	f.Pid, _ = strconv.Atoi(field(out, "pid"))
	return f, nil
}

func (*mac) Idle() (time.Duration, error) {
	out, err := output("ioreg", "-r", "-k", "HIDIdleTime", "-d", "1")
	if err != nil {
		return 0, err
	}
	return idleFrom(out)
}

// idleFrom reads the nanoseconds since the last input from ioreg's text.
func idleFrom(out []byte) (time.Duration, error) {
	_, rest, ok := strings.Cut(string(out), `"HIDIdleTime" = `)
	if !ok {
		return 0, syscall.ENOENT
	}
	end := strings.IndexFunc(rest, func(c rune) bool { return c < '0' || c > '9' })
	if end < 0 {
		end = len(rest)
	}
	ns, err := strconv.ParseInt(rest[:end], 10, 64)
	return time.Duration(ns), err
}

func (m *mac) Boot() int64 {
	if m.boot == 0 {
		// "{ sec = 1795891928, usec = 542640 } Sat Nov 28 ..."
		out, _ := output("sysctl", "-n", "kern.boottime")
		if _, rest, ok := strings.Cut(string(out), "sec = "); ok {
			if sec, err := strconv.ParseInt(rest[:strings.IndexByte(rest+",", ',')], 10, 64); err == nil {
				m.boot = sec * 1000
			}
		}
	}
	return m.boot
}

// The Mac changes its start time on every real start, so the awake counter is not needed here.
func (*mac) Awake() int64 { return 0 }

func (*mac) Running() []Front {
	out, err := output("lsappinfo", "list")
	if err != nil {
		return nil
	}
	return appsFrom(out)
}

// appsFrom reads lsappinfo's list: an entry opens with ` 3) "Name" ASN:...`, and its bundleID and pid follow.
// A numbered line with no name in quotes opens an entry too, so its pid never lands on the app before it.
func appsFrom(out []byte) []Front {
	apps, _ := listFrom(out)
	return apps
}

// foreFrom keeps the apps with windows of their own, the ones the Mac calls "Foreground".
func foreFrom(out []byte) []Front {
	apps, fore := listFrom(out)
	var open []Front
	for i, a := range apps {
		if fore[i] {
			open = append(open, a)
		}
	}
	return open
}

// Windows names the apps that are open. Their windows' titles need the Accessibility switch, so there are none.
func (*mac) Windows() ([]Front, error) {
	out, err := output("lsappinfo", "list")
	if err != nil {
		return nil, err
	}
	return foreFrom(out), nil
}

func listFrom(out []byte) ([]Front, []bool) {
	var apps []Front
	var fore []bool
	lines := bufio.NewScanner(bytes.NewReader(out))
	lines.Buffer(make([]byte, 1<<16), 1<<20)
	for lines.Scan() {
		l := strings.TrimSpace(lines.Text())
		number, rest, numbered := strings.Cut(l, ") ")
		if _, err := strconv.Atoi(number); err != nil {
			numbered = false
		}
		switch {
		case numbered && strings.Contains(rest, "ASN:"):
			name := ""
			if strings.HasPrefix(rest, `"`) {
				name, _, _ = strings.Cut(rest[1:], `" ASN:`)
			}
			apps = append(apps, Front{Name: name})
			fore = append(fore, false)
		case len(apps) == 0:
		case strings.HasPrefix(l, `bundleID="`):
			apps[len(apps)-1].ID = strings.Trim(strings.TrimPrefix(l, "bundleID="), `" `)
		case strings.HasPrefix(l, "pid = "):
			pid, _, _ := strings.Cut(strings.TrimPrefix(l, "pid = "), " ")
			apps[len(apps)-1].Pid, _ = strconv.Atoi(pid)
			fore[len(apps)-1] = strings.Contains(l, `type="Foreground"`)
		}
	}
	return apps, fore
}

// alert shows why the program could not start: started from the Finder there is no terminal.
func alert(text string) {
	text = strings.NewReplacer(`\`, `\\`, `"`, `\"`).Replace(text)
	exec.Command("osascript", "-e", `display alert "CyberFocus" message "`+text+`"`).Run()
}

// Close asks an app to end, the way a log-out does. It saves nothing, so the list is for apps with nothing to save.
func (*mac) Close(pid int) error { return syscall.Kill(pid, syscall.SIGTERM) }
