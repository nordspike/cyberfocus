package main

import (
	"os"
	"runtime"
	"strings"
	"syscall"
	"unsafe"
)

// connURL is the script's address this run last wrote into the connection's own options ("" before the first write).
// Only the look writes it, one at a time.
var connURL string

// setPAC writes the proxy script's address into the person's own Internet settings (no administrator needed), the
// same value the Settings app's "Use setup script" writes, and tells the running programs that it changed.
// mine is the address without its mark. A script that is somebody else's is left alone: "other".
// keep is the file that holds the connection's flags as they were before the gate's first write.
// "written" says the setting holds, not that a browser obeys it: gate.go tells that from the browsers themselves.
func setPAC(url, mine, keep string) string {
	path, _ := syscall.UTF16PtrFromString(`Software\Microsoft\Windows\CurrentVersion\Internet Settings`)
	name, _ := syscall.UTF16PtrFromString("AutoConfigURL")
	var key syscall.Handle
	if syscall.RegOpenKeyEx(syscall.HKEY_CURRENT_USER, path, 0, syscall.KEY_QUERY_VALUE|syscall.KEY_SET_VALUE, &key) != nil {
		return "failed"
	}
	defer syscall.RegCloseKey(key)
	buf := make([]uint16, 1024)
	n := uint32(len(buf) * 2)
	var kind uint32
	cur := ""
	switch err := syscall.RegQueryValueEx(key, name, nil, &kind, (*byte)(unsafe.Pointer(&buf[0])), &n); {
	case err == syscall.ERROR_FILE_NOT_FOUND:
	case err != nil || (kind != syscall.REG_SZ && kind != syscall.REG_EXPAND_SZ):
		// A script's address that cannot be read is somebody else's.
		return "other"
	default:
		cur = syscall.UTF16ToString(buf[:n/2])
	}
	if cur != "" && !strings.HasPrefix(cur, mine) {
		return "other"
	}
	// A proxy set by hand (a company's): a script would outrank it, so nothing is written.
	var on, four uint32 = 0, 4
	enable, _ := syscall.UTF16PtrFromString("ProxyEnable")
	if syscall.RegQueryValueEx(key, enable, nil, &kind, (*byte)(unsafe.Pointer(&on)), &four) == nil && kind == syscall.REG_DWORD && on != 0 {
		return "other"
	}
	if cur != url {
		val, err := syscall.UTF16FromString(url)
		if err != nil {
			return "failed"
		}
		advapi := syscall.NewLazyDLL("advapi32.dll")
		if r, _, _ := advapi.NewProc("RegSetValueExW").Call(uintptr(key), uintptr(unsafe.Pointer(name)), 0, uintptr(syscall.REG_SZ),
			uintptr(unsafe.Pointer(&val[0])), uintptr(len(val)*2)); r != 0 {
			return "failed"
		}
	}
	// The connection's own options, and Windows told to read them again, only at the first write of this run and when
	// the address changed (connDue): the half minute's look only checks the plain setting above.
	if !connDue(connURL, url, cur) {
		return "written"
	}
	wininet := syscall.NewLazyDLL(systemFile("wininet.dll"))
	set, query := wininet.NewProc("InternetSetOptionW"), wininet.NewProc("InternetQueryOptionW")
	if set.Find() != nil || query.Find() != nil {
		return "failed"
	}
	// How the connection was before the gate's first write, so auto-detect is put back when the gate is taken off.
	if flags, ok := connFlags(query); ok {
		keepFlags(keep, flags)
	}
	// Windows 10 and 11 keep the setting that counts in the connection's own options (the DefaultConnectionSettings
	// value, under HKCU, so no administrator): a script given only as the string above is often passed over.
	// Direct, with the script. "Automatically detect settings" is left off: it can outrank the script.
	if !connWrite(set, gateFlags, url) {
		return "failed"
	}
	connURL = url
	return "written"
}

// clearPAC takes the gate off: the script's address out of the setting when it is the program's, and the connection's
// flags as they were before the gate (auto-detect back on when it was on). Somebody else's script is left alone.
func clearPAC(mine, keep string) error {
	path, _ := syscall.UTF16PtrFromString(`Software\Microsoft\Windows\CurrentVersion\Internet Settings`)
	name, _ := syscall.UTF16PtrFromString("AutoConfigURL")
	var key syscall.Handle
	if err := syscall.RegOpenKeyEx(syscall.HKEY_CURRENT_USER, path, 0, syscall.KEY_QUERY_VALUE|syscall.KEY_SET_VALUE, &key); err != nil {
		return err
	}
	defer syscall.RegCloseKey(key)
	buf := make([]uint16, 1024)
	n := uint32(len(buf) * 2)
	var kind uint32
	if syscall.RegQueryValueEx(key, name, nil, &kind, (*byte)(unsafe.Pointer(&buf[0])), &n) != nil ||
		!strings.HasPrefix(syscall.UTF16ToString(buf[:n/2]), mine) {
		return nil
	}
	advapi := syscall.NewLazyDLL("advapi32.dll")
	if r, _, _ := advapi.NewProc("RegDeleteValueW").Call(uintptr(key), uintptr(unsafe.Pointer(name))); r != 0 {
		return syscall.Errno(r)
	}
	set := syscall.NewLazyDLL(systemFile("wininet.dll")).NewProc("InternetSetOptionW")
	if err := set.Find(); err != nil {
		return err
	}
	before, ok := keptFlags(keep)
	if !ok {
		before = proxyDirect
	}
	if !connWrite(set, restoreFlags(before), "") {
		return syscall.EINVAL
	}
	connURL = ""
	os.Remove(keep)
	return nil
}

// connFlags reads the connection's flags (INTERNET_PER_CONN_FLAGS).
func connFlags(query *syscall.LazyProc) (uint32, bool) {
	opts := [1]perConnOption{{option: 1}}
	list := perConnList{count: 1, options: &opts[0]}
	list.size = uint32(unsafe.Sizeof(list))
	size := list.size
	// 75: INTERNET_OPTION_PER_CONNECTION_OPTION, for the computer's own connection (no name).
	r, _, _ := query.Call(0, 75, uintptr(unsafe.Pointer(&list)), uintptr(unsafe.Pointer(&size)))
	runtime.KeepAlive(&opts)
	if r == 0 {
		return 0, false
	}
	return uint32(opts[0].value), true
}

// connWrite writes the connection's flags, and the script's address when there is one, then tells the running programs
// to read the settings again (39: they changed; 37: read them again).
func connWrite(set *syscall.LazyProc, flags uint32, url string) bool {
	opts := [2]perConnOption{{option: 1, value: uintptr(flags)}}
	count := uint32(1)
	var u *uint16
	if url != "" {
		var err error
		if u, err = syscall.UTF16PtrFromString(url); err != nil {
			return false
		}
		opts[1] = perConnOption{option: 4, value: uintptr(unsafe.Pointer(u))}
		count = 2
	}
	list := perConnList{count: count, options: &opts[0]}
	list.size = uint32(unsafe.Sizeof(list))
	r, _, _ := set.Call(0, 75, uintptr(unsafe.Pointer(&list)), unsafe.Sizeof(list))
	// The script's address is held in the list as a bare number: kept alive by hand until the call is over.
	runtime.KeepAlive(u)
	runtime.KeepAlive(&opts)
	if r == 0 {
		return false
	}
	set.Call(0, 39, 0, 0)
	set.Call(0, 37, 0, 0)
	return true
}

// perConnOption is INTERNET_PER_CONN_OPTIONW: a number, or a pointer to a string, in the same place.
type perConnOption struct {
	option uint32
	value  uintptr
}

// perConnList is INTERNET_PER_CONN_OPTION_LISTW. No connection name: the computer's own connection.
type perConnList struct {
	size       uint32
	connection *uint16
	count      uint32
	failed     uint32
	options    *perConnOption
}
