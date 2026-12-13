package skills

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestBuiltinsAreWellFormed(t *testing.T) {
	b := Builtins()
	if len(b) < 8 {
		t.Fatalf("expected the built-in library, got %d skills", len(b))
	}
	seen := map[string]bool{}
	for _, sk := range b {
		if !ValidName(sk.Name) || seen[sk.Name] {
			t.Errorf("bad or duplicate name %q", sk.Name)
		}
		seen[sk.Name] = true
		if len(sk.Description) < 40 {
			t.Errorf("%s: description should say what and when (%q)", sk.Name, sk.Description)
		}
		if !strings.HasPrefix(strings.TrimSpace(sk.Body), "# ") {
			t.Errorf("%s: body should start with a heading", sk.Name)
		}
	}
}

func TestProjectStore(t *testing.T) {
	dir := t.TempDir()
	_ = os.MkdirAll(filepath.Join(dir, ".appdesign"), 0o755)
	s := Store{Dir: dir}

	// save validation
	if err := s.Save("Bad Name", "x"); err == nil {
		t.Fatal("expected invalid name error")
	}
	if err := s.Save("brand", "# no frontmatter"); err == nil {
		t.Fatal("expected frontmatter error")
	}
	if err := s.Save("brand", "---\nname: other\ndescription: d\n---\n# x"); err == nil {
		t.Fatal("expected name mismatch error")
	}
	brand := "---\nname: brand\ndescription: Our brand voice and colors; load for any marketing screen.\n---\n# Brand\nUse coral."
	if err := s.Save("brand", brand); err != nil {
		t.Fatal(err)
	}

	// override a built-in
	over := "---\nname: accessibility\ndescription: Team a11y rules that replace the default checklist.\n---\n# Ours"
	if err := s.Save("accessibility", over); err != nil {
		t.Fatal(err)
	}
	got, err := s.Get("accessibility")
	if err != nil || got.Source != "project" || !got.Overrides || got.Body != "# Ours" {
		t.Fatalf("override not applied: %+v %v", got, err)
	}

	// disable + index
	if err := s.SetEnabled("brand", false); err != nil {
		t.Fatal(err)
	}
	idx := s.Index()
	if strings.Contains(idx, "**brand**") {
		t.Fatal("disabled skill must not be in the index")
	}
	if !strings.Contains(idx, "**mobile-layout**") || !strings.Contains(idx, ".appdesign/builtin-skills/mobile-layout.md") {
		t.Fatalf("index missing built-in with path:\n%s", idx)
	}
	_ = s.SetEnabled("brand", true)
	if !strings.Contains(s.Index(), "**brand**") {
		t.Fatal("re-enabled skill missing from index")
	}

	// delete
	if err := s.Delete("mobile-layout"); err == nil {
		t.Fatal("built-ins can't be deleted")
	}
	if err := s.Delete("brand"); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Get("brand"); err == nil {
		t.Fatal("deleted skill still listed")
	}

	s.MaterializeBuiltins()
	if _, err := os.Stat(filepath.Join(dir, ".appdesign", "builtin-skills", "forms-input.md")); err != nil {
		t.Fatal("built-ins not materialized")
	}
}
