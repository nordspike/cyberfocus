//go:build !windows

package main

// setPAC tells the computer of the proxy script. Only Windows is told for now: "off" says the gate does not hold here.
func setPAC(url, mine, keep string) string { return "off" }

// clearPAC takes the gate off. Nothing was written here, so there is nothing to take off.
func clearPAC(mine, keep string) error { return nil }
