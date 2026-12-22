package main

import (
	"errors"
	"image"
	"image/jpeg"
	"os"
	"os/exec"
	"path/filepath"
	"sync"
	"syscall"
	"unsafe"
)

var (
	gdi32          = syscall.NewLazyDLL("gdi32.dll")
	procGetDC      = user32.NewProc("GetDC")
	procReleaseDC  = user32.NewProc("ReleaseDC")
	procMetrics    = user32.NewProc("GetSystemMetrics")
	procBeep       = user32.NewProc("MessageBeep")
	procMemDC      = gdi32.NewProc("CreateCompatibleDC")
	procMemBitmap  = gdi32.NewProc("CreateCompatibleBitmap")
	procSelect     = gdi32.NewProc("SelectObject")
	procBitBlt     = gdi32.NewProc("BitBlt")
	procBits       = gdi32.NewProc("GetDIBits")
	procDeleteObj  = gdi32.NewProc("DeleteObject")
	procDeleteMemD = gdi32.NewProc("DeleteDC")
	procDpiAware   = user32.NewProc("SetProcessDpiAwarenessContext")
	dpiOnce        sync.Once
)

// Shot keeps a picture of all the screens in a file, as Windows draws them now. No permission is asked for one.
func (*windows) Shot(path string) error {
	// Windows gives a program that does not say otherwise a scaled-down screen. Said once: per monitor, version 2 (-4).
	dpiOnce.Do(func() {
		if procDpiAware.Find() == nil {
			procDpiAware.Call(^uintptr(3))
		}
	})
	metric := func(i uintptr) int32 { v, _, _ := procMetrics.Call(i); return int32(v) }
	// The virtual screen: every monitor as one rectangle (SM_XVIRTUALSCREEN 76 to SM_CYVIRTUALSCREEN 79).
	x, y, w, h := metric(76), metric(77), metric(78), metric(79)
	if w <= 0 || h <= 0 || w > 20000 || h > 20000 {
		return errors.New("no screen")
	}
	screen, _, _ := procGetDC.Call(0)
	if screen == 0 {
		return errors.New("no screen")
	}
	defer procReleaseDC.Call(0, screen)
	mem, _, _ := procMemDC.Call(screen)
	if mem == 0 {
		return errors.New("no room for a picture")
	}
	defer procDeleteMemD.Call(mem)
	bmp, _, _ := procMemBitmap.Call(screen, uintptr(w), uintptr(h))
	if bmp == 0 {
		return errors.New("no room for a picture")
	}
	defer procDeleteObj.Call(bmp)
	old, _, _ := procSelect.Call(mem, bmp)
	copied, _, _ := procBitBlt.Call(mem, 0, 0, uintptr(w), uintptr(h), screen, uintptr(x), uintptr(y), 0x00CC0020) // SRCCOPY
	procSelect.Call(mem, old)
	if copied == 0 {
		return errors.New("the screen could not be read")
	}
	// BITMAPINFOHEADER: 32 bits a point, top row first (a negative height).
	head := struct {
		Size          uint32
		Width, Height int32
		Planes, Bits  uint16
		Compression   uint32
		SizeImage     uint32
		XPels, YPels  int32
		Used, Needed  uint32
	}{Size: 40, Width: w, Height: -h, Planes: 1, Bits: 32}
	pix := make([]byte, int(w)*int(h)*4)
	if n, _, _ := procBits.Call(mem, bmp, 0, uintptr(h), uintptr(unsafe.Pointer(&pix[0])), uintptr(unsafe.Pointer(&head)), 0); n == 0 {
		return errors.New("the picture could not be read")
	}
	// Windows gives blue, green, red; the picture wants red, green, blue.
	for i := 0; i < len(pix); i += 4 {
		pix[i], pix[i+2], pix[i+3] = pix[i+2], pix[i], 255
	}
	f, err := os.OpenFile(path, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600)
	if err != nil {
		return err
	}
	err = jpeg.Encode(f, &image.RGBA{Pix: pix, Stride: int(w) * 4, Rect: image.Rect(0, 0, int(w), int(h))}, &jpeg.Options{Quality: 60})
	if closed := f.Close(); err == nil {
		err = closed
	}
	return err
}

// popUp shows the check-in's question in a small window of its own, with Windows' own sound when asked for.
// Without Edge there is no such window: the question waits in the panel.
func popUp(url, dir string, sound bool) {
	if sound {
		procBeep.Call(0x40) // MB_ICONASTERISK
	}
	exe := edge(os.Getenv)
	if exe == "" || dir == "" {
		return
	}
	cmd := exec.Command(exe, popArgs(url, filepath.Join(dir, "window"))...)
	if cmd.Start() == nil {
		cmd.Process.Release()
	}
}
