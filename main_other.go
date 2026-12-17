//go:build !windows

// Headless build for testing the host on Linux/macOS: serves the page and prints its URL.
package main

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"time"
)

func defaultDir() string {
	h, _ := os.UserHomeDir()
	return filepath.Join(h, "Documents", "DeskLite")
}

func openFolder(string) error { return nil }

func pickFolder(string) (string, error) { return "", errors.New("folder dialog is Windows only") }

func main() {
	initPaths()
	loadKv()
	loadUsers()
	if err := startServer(); err != nil {
		fmt.Println(err)
		os.Exit(1)
	}
	fmt.Println(appURL())
	fmt.Println("TOKEN " + token)
	started := time.Now()
	for !pingTimedOut(started) {
		time.Sleep(time.Second)
	}
}
