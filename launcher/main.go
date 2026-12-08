// PDFView başlatıcı: yerleşik arayüzü geçici klasöre yazar ve kendi uygulama penceresinde açar.
// Kurulum gerekmez, ağ kullanılmaz.
//
// Windows'ta pencere, Windows 10/11 ile gelen Microsoft Edge WebView2 çalışma zamanıdır (sekme, adres çubuğu yoktur).
// Çalışma zamanı yoksa Edge/Chrome uygulama penceresi (--app) kullanılır. Exe'ye bırakılan PDF'ler adresin sonuna
// #open=… olarak eklenir ve açılır.
package main

import (
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"encoding/hex"
	_ "embed"
	"io"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
)

//go:embed pdfview.html.gz
var pageGz []byte

func page() []byte {
	r, err := gzip.NewReader(bytes.NewReader(pageGz))
	if err != nil {
		return nil
	}
	b, _ := io.ReadAll(r)
	return b
}

func findBrowser() string {
	var c []string
	if runtime.GOOS == "windows" {
		pf, pf86, lad := os.Getenv("ProgramFiles"), os.Getenv("ProgramFiles(x86)"), os.Getenv("LOCALAPPDATA")
		for _, base := range []string{pf86, pf, lad} {
			if base == "" {
				continue
			}
			c = append(c, filepath.Join(base, `Microsoft\Edge\Application\msedge.exe`), filepath.Join(base, `Google\Chrome\Application\chrome.exe`))
		}
	} else {
		for _, n := range []string{"microsoft-edge", "google-chrome", "chromium", "chromium-browser"} {
			if p, err := exec.LookPath(n); err == nil {
				c = append(c, p)
			}
		}
	}
	for _, p := range c {
		if st, err := os.Stat(p); err == nil && !st.IsDir() {
			return p
		}
	}
	return ""
}

func main() {
	dir := filepath.Join(os.TempDir(), "PDFView-app")
	os.MkdirAll(dir, 0o755)
	// arayüz yalnız sürüm değişince yeniden yazılır (açılış hızı)
	sum := sha256.Sum256(pageGz)
	html := filepath.Join(dir, "pdfview-"+hex.EncodeToString(sum[:6])+".html")
	if st, err := os.Stat(html); err != nil || st.Size() < 1024 {
		if old, _ := filepath.Glob(filepath.Join(dir, "pdfview-*.html")); len(old) > 0 {
			for _, o := range old {
				os.Remove(o)
			}
		}
		if err := os.WriteFile(html, page(), 0o644); err != nil {
			os.Exit(1)
		}
	}
	u := "file:///" + strings.TrimPrefix(filepath.ToSlash(html), "/")
	files := argFiles(os.Args[1:])
	if len(files) > 0 {
		u += "#" + url.Values{"open": {strings.Join(files, "\n")}}.Encode()
	}
	// 1) yerel uygulama penceresi (WebView2)
	if os.Getenv("PDFVIEW_BROWSER") == "" && runNative(u, dir, files) {
		return
	}
	// 2) Edge / Chrome uygulama penceresi
	if b := findBrowser(); b != "" {
		cmd := exec.Command(b, "--app="+u, "--user-data-dir="+filepath.Join(dir, "profile"), "--no-first-run", "--no-default-browser-check",
			"--start-maximized", "--disable-features=Translate", "--allow-file-access-from-files")
		if cmd.Start() == nil {
			return
		}
	}
	// 3) varsayılan program
	if runtime.GOOS == "windows" {
		exec.Command("rundll32", "url.dll,FileProtocolHandler", html).Start()
	} else {
		exec.Command("xdg-open", html).Start()
	}
}

// argFiles: exe'ye bırakılan / "Birlikte aç" ile verilen dosyalar
func argFiles(args []string) []string {
	var files []string
	for _, a := range args {
		p, err := filepath.Abs(a)
		if err != nil {
			continue
		}
		if st, err := os.Stat(p); err == nil && !st.IsDir() {
			files = append(files, p)
		}
	}
	return files
}
