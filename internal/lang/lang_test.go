package lang

import (
	"strings"
	"testing"
)

func TestForKeepsOnlyThePlatformSections(t *testing.T) {
	phone, web, desk := For("ios"), For("web"), For("desktop")
	for name, s := range map[string]string{"ios": phone, "web": web, "desktop": desk} {
		if strings.Contains(s, "<!-- only") || strings.Contains(s, "<!-- /only") {
			t.Fatalf("%s: markers left in the text", name)
		}
	}
	if !strings.Contains(phone, "## Phone screens") || strings.Contains(phone, "## Responsive") || strings.Contains(phone, "## Website screens") {
		t.Fatal("phone reference should have the phone section only")
	}
	if !strings.Contains(web, "## Website screens") || !strings.Contains(web, "## Responsive") || strings.Contains(web, "## Desktop app screens") || strings.Contains(web, "## Phone screens") {
		t.Fatal("web reference should have the website and responsive sections")
	}
	if !strings.Contains(desk, "## Desktop app screens") || !strings.Contains(desk, "## Responsive") || strings.Contains(desk, "## Website screens") {
		t.Fatal("desktop reference should have the desktop and responsive sections")
	}
	if For("android") != phone {
		t.Fatal("android uses the phone sections")
	}
	if len(web) >= len(Spec) {
		t.Fatal("filtered reference should be shorter than the full one")
	}
}

func TestDeviceOf(t *testing.T) {
	cases := map[string]string{
		"app \"Shop\" device=web\ntheme\n": "web",
		"app \"Notes\" desktop\n":           "desktop",
		"app \"X\"\n":                        "ios",
		"theme\napp \"Y\" device=android":   "android",
	}
	for src, want := range cases {
		if got := DeviceOf(src); got != want {
			t.Errorf("DeviceOf(%q) = %q, want %q", src, got, want)
		}
	}
}
