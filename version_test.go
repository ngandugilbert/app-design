package main

import "testing"

func TestAppVersionFromConfig(t *testing.T) {
	if v := appVersion(); v != "1.0.0" {
		t.Fatalf("appVersion() = %q, want the info.version from build/config.yml", v)
	}
}
