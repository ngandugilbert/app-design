//go:build !windows

package cloud

// Outside Windows the session file relies on its 0600 permissions.

func protect(b []byte) ([]byte, error)   { return b, nil }
func unprotect(b []byte) ([]byte, error) { return b, nil }
