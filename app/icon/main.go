// The icon of the Windows program: Nordspike's N in white on a black tile, in the sizes Windows asks for.
//
//	go run ./icon                  draws it and writes rsrc_windows_amd64.syso, which the Go linker puts into DeepFocus.exe
//	go run ./icon -check <file>    says whether a built Windows program carries exactly that icon
//	go run ./icon -look <folder>   writes every size as a PNG and all of them as one .ico, to look at
//
// It is run from the app folder. The N is read from the panel's own drawing of it (panel/src/lib/n.ts).
package main

import (
	"bytes"
	"debug/pe"
	"flag"
	"fmt"
	"image/png"
	"os"
	"path/filepath"
)

func fail(format string, a ...any) {
	fmt.Fprintf(os.Stderr, "icon: "+format+"\n", a...)
	os.Exit(1)
}

// carried reads the icon out of a built Windows program.
func carried(file string) ([]picture, error) {
	f, err := pe.Open(file)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	head, ok := f.OptionalHeader.(*pe.OptionalHeader64)
	if !ok {
		return nil, fmt.Errorf("not a 64-bit Windows program")
	}
	at := head.DataDirectory[pe.IMAGE_DIRECTORY_ENTRY_RESOURCE].VirtualAddress
	for _, s := range f.Sections {
		if at != 0 && s.VirtualAddress == at {
			sec, err := s.Data()
			if err != nil {
				return nil, err
			}
			return icons(sec, at)
		}
	}
	return nil, fmt.Errorf("the program has no resources")
}

func main() {
	check := flag.String("check", "", "a built Windows program to look for the icon in")
	look := flag.String("look", "", "a folder to write every size into as a PNG, and all of them as one .ico")
	flag.Parse()
	src, err := os.ReadFile(filepath.Join("..", "panel", "src", "lib", "n.ts"))
	if err != nil {
		fail("%v (run it from the app folder)", err)
	}
	m, err := readMark(string(src))
	if err != nil {
		fail("%v", err)
	}
	pics := pictures(m)
	switch {
	case *check != "":
		got, err := carried(*check)
		if err != nil {
			fail("%s: %v", *check, err)
		}
		if len(got) != len(pics) {
			fail("%s carries %d pictures, not the icon's %d", *check, len(got), len(pics))
		}
		for i := range pics {
			if got[i].size != pics[i].size || !bytes.Equal(got[i].data, pics[i].data) {
				fail("%s: the %d px picture is not the icon's", *check, pics[i].size)
			}
		}
		fmt.Printf("icon: %s carries the icon in %d sizes\n", filepath.Base(*check), len(pics))
	case *look != "":
		for _, size := range sizes {
			out, err := os.Create(filepath.Join(*look, fmt.Sprintf("icon-%d.png", size)))
			if err != nil {
				fail("%v", err)
			}
			png.Encode(out, draw(m, size))
			out.Close()
		}
		if err := os.WriteFile(filepath.Join(*look, "DeepFocus.ico"), file(pics), 0o644); err != nil {
			fail("%v", err)
		}
	default:
		sec, places := section(pics)
		if err := os.WriteFile("rsrc_windows_amd64.syso", object(sec, places), 0o644); err != nil {
			fail("%v", err)
		}
	}
}
