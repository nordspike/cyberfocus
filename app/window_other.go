//go:build !windows

package main

// ownWindow is for Windows so far (window_windows.go). Elsewhere the panel opens as a tab.
func ownWindow(string, string) bool { return false }
