package main

// Yerel dosya köprüsü (platformdan bağımsız kısım): 127.0.0.1 üzerinde, yalnız sayfanın bildiği bir anahtarla çalışır.
// Yalnız izin verilen yollar okunur/yazılır: kullanıcının Windows pencerelerinde seçtiği dosya ve klasörler, exe'ye
// bırakılan dosyalar ve uygulamanın geçici klasörü. Büyük dosyalar parça parça (a=1) eklenerek yazılır.

import (
	"crypto/rand"
	"encoding/hex"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
)

type fsBridge struct {
	mu    sync.Mutex
	roots []string
	token string
	port  int
}

// allow: dosya ya da klasör yolunu izinli yapar (dosyanın kendisi; klasörün altı)
func (b *fsBridge) allow(p string) bool {
	p, err := filepath.Abs(p)
	if err != nil || p == "" {
		return false
	}
	p = filepath.Clean(p)
	b.mu.Lock()
	defer b.mu.Unlock()
	for _, r := range b.roots {
		if strings.EqualFold(r, p) {
			return true
		}
	}
	b.roots = append(b.roots, p)
	return true
}

// inside: yol mutlak, temiz ve izin verilen bir kökün kendisi ya da altında mı (.. ile dışarı çıkılamaz)
func (b *fsBridge) inside(p string) (string, bool) {
	if p == "" || !filepath.IsAbs(p) {
		return "", false
	}
	c := filepath.Clean(p)
	b.mu.Lock()
	defer b.mu.Unlock()
	for _, r := range b.roots {
		rel, err := filepath.Rel(r, c)
		if err == nil && rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator)) && !filepath.IsAbs(rel) {
			return c, true
		}
	}
	return "", false
}

func (b *fsBridge) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	h := w.Header()
	h.Set("Access-Control-Allow-Origin", "*")
	h.Set("Access-Control-Allow-Methods", "GET, PUT, POST, OPTIONS")
	h.Set("Access-Control-Allow-Headers", "*")
	h.Set("Access-Control-Allow-Private-Network", "true")
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	q := r.URL.Query()
	if q.Get("t") != b.token {
		http.Error(w, "yetkisiz", http.StatusForbidden)
		return
	}
	p, ok := b.inside(q.Get("p"))
	if !ok {
		http.Error(w, "izin verilmeyen yol", http.StatusForbidden)
		return
	}
	switch r.URL.Path {
	case "/read":
		f, err := os.Open(p)
		if err != nil {
			http.Error(w, err.Error(), http.StatusNotFound)
			return
		}
		defer f.Close()
		if st, err := f.Stat(); err == nil {
			h.Set("Content-Length", strconv.FormatInt(st.Size(), 10))
			h.Set("X-Mtime", strconv.FormatInt(st.ModTime().UnixMilli(), 10))
		}
		h.Set("Content-Type", "application/octet-stream")
		io.CopyBuffer(w, f, make([]byte, 1<<20))
		return
	case "/stat":
		st, err := os.Stat(p)
		if err != nil {
			http.Error(w, err.Error(), http.StatusNotFound)
			return
		}
		h.Set("Content-Type", "application/json")
		io.WriteString(w, `{"size":`+strconv.FormatInt(st.Size(), 10)+`,"mtime":`+strconv.FormatInt(st.ModTime().UnixMilli(), 10)+`,"dir":`+strconv.FormatBool(st.IsDir())+`}`)
		return
	case "/write":
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		// önce geçici dosyaya yazılır, bitince yerine konur: yazma yarıda kalırsa özgün dosya bozulmaz
		if q.Get("a") == "1" {
			f, err := os.OpenFile(p, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o644)
			if err != nil {
				http.Error(w, err.Error(), http.StatusInternalServerError)
				return
			}
			_, err = io.CopyBuffer(struct{ io.Writer }{f}, r.Body, make([]byte, 1<<20))
			if cerr := f.Close(); err == nil {
				err = cerr
			}
			if err != nil {
				http.Error(w, err.Error(), http.StatusInternalServerError)
				return
			}
			break
		}
		tmp := p + ".pdfview-tmp"
		f, err := os.OpenFile(tmp, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o644)
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		_, err = io.CopyBuffer(struct{ io.Writer }{f}, r.Body, make([]byte, 1<<20))
		if cerr := f.Close(); err == nil {
			err = cerr
		}
		if err == nil {
			err = replaceFile(tmp, p)
		}
		if err != nil {
			os.Remove(tmp)
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
	case "/remove":
		if st, err := os.Stat(p); err == nil && !st.IsDir() {
			if err := os.Remove(p); err != nil {
				http.Error(w, err.Error(), http.StatusInternalServerError)
				return
			}
		}
	default:
		http.NotFound(w, r)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func replaceFile(tmp, dst string) error {
	if err := os.Rename(tmp, dst); err == nil {
		return nil
	}
	// Windows'ta hedef açık/salt okunur olabilir: kopyalayarak dene
	src, err := os.Open(tmp)
	if err != nil {
		return err
	}
	defer src.Close()
	out, err := os.OpenFile(dst, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o644)
	if err != nil {
		return err
	}
	_, err = io.Copy(out, src)
	if cerr := out.Close(); err == nil {
		err = cerr
	}
	if err == nil {
		os.Remove(tmp)
	}
	return err
}

func startFsBridge() *fsBridge {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return nil
	}
	k := make([]byte, 24)
	if _, err := rand.Read(k); err != nil {
		ln.Close()
		return nil
	}
	b := &fsBridge{token: hex.EncodeToString(k), port: ln.Addr().(*net.TCPAddr).Port}
	go http.Serve(ln, b)
	return b
}
