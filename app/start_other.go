//go:build !windows

package main

import "errors"

func startMenu() error { return errors.New("the Start menu is a part of Windows") }
