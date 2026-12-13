package main

import (
	"os"
	"strings"

	"golang.org/x/sys/windows/registry"
)

// refreshPath adds folders that installers have put on PATH since the app
// started, so a newly installed tool (Node.js, an agent CLI) is found on the
// next connect without restarting.
func refreshPath() {
	paths := []string{os.Getenv("PATH")}
	for _, k := range []struct {
		root registry.Key
		path string
	}{
		{registry.LOCAL_MACHINE, `SYSTEM\CurrentControlSet\Control\Session Manager\Environment`},
		{registry.CURRENT_USER, `Environment`},
	} {
		key, err := registry.OpenKey(k.root, k.path, registry.QUERY_VALUE)
		if err != nil {
			continue
		}
		if v, _, err := key.GetStringValue("Path"); err == nil {
			if expanded, err := registry.ExpandString(v); err == nil {
				v = expanded
			}
			paths = append(paths, v)
		}
		key.Close()
	}
	_ = os.Setenv("PATH", mergePaths(strings.Join(paths, string(os.PathListSeparator))))
}

// mergePaths drops empty and repeated entries, keeping the first of each.
func mergePaths(list string) string {
	seen := map[string]bool{}
	var out []string
	for _, p := range strings.Split(list, string(os.PathListSeparator)) {
		key := strings.ToLower(strings.TrimRight(p, `\`))
		if p != "" && !seen[key] {
			seen[key] = true
			out = append(out, p)
		}
	}
	return strings.Join(out, string(os.PathListSeparator))
}
