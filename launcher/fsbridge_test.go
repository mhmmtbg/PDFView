package main

import (
	"bytes"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"testing"
)

func TestFsBridge(t *testing.T) {
	b := startFsBridge()
	dir := t.TempDir()
	p := filepath.Join(dir, "a.pdf")
	os.WriteFile(p, []byte("%PDF-1.7 eski"), 0o644)
	if !b.allow(p) {
		t.Fatal("izin verilmedi")
	}
	base := fmt.Sprintf("http://127.0.0.1:%d", b.port)
	r, err := http.Get(base + "/read?t=" + b.token + "&p=" + url.QueryEscape(p))
	if err != nil || r.StatusCode != 200 {
		t.Fatal("okuma", err)
	}
	got, _ := io.ReadAll(r.Body)
	r.Body.Close()
	if string(got) != "%PDF-1.7 eski" {
		t.Fatal("okunan yanlış")
	}
	req, _ := http.NewRequest(http.MethodPut, base+"/write?t="+b.token+"&p="+url.QueryEscape(p), bytes.NewReader([]byte("%PDF-1.7 yeni")))
	r, err = http.DefaultClient.Do(req)
	if err != nil || r.StatusCode != 204 {
		t.Fatal("yazma", err)
	}
	if got, _ := os.ReadFile(p); string(got) != "%PDF-1.7 yeni" {
		t.Fatal("yazılan yanlış")
	}
	// izinli dosyanın kardeşi izinsiz
	r, _ = http.Get(base + "/read?t=" + b.token + "&p=" + url.QueryEscape(filepath.Join(dir, "b.pdf")))
	if r.StatusCode != 403 {
		t.Fatal("izinsiz okuma kabul edildi")
	}
	r, _ = http.Get(base + "/read?t=yanlis&p=" + url.QueryEscape(p))
	if r.StatusCode != 403 {
		t.Fatal("anahtarsız okuma kabul edildi")
	}
}
