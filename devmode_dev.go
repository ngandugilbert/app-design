//go:build !production

package main

// devBuild is true for `wails3 dev` and plain `go build`: updates are checked
// but never installed. Release builds use the production tag.
const devBuild = true
