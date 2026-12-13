//go:build !windows

package main

// Elsewhere PATH comes from the shell that started the app.
func refreshPath() {}
