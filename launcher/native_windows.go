//go:build windows

package main

// Yerel uygulama penceresi: Microsoft Edge WebView2 (Windows 10/11 ile gelir, kurulum gerektirmez).
// Pencere büyütülmüş açılır; F11 (sayfadaki kısayol → pvFullscreen) gerçek tam ekran ile pencere arasında geçer.
// Çalışma zamanı bulunamazsa ya da pencere oluşturulamazsa false döner ve tarayıcı uygulama penceresine düşülür.

import (
	"encoding/json"
	"os"
	"path/filepath"
	"syscall"
	"unsafe"

	webview2 "github.com/jchv/go-webview2"
	"github.com/jchv/go-webview2/webviewloader"
)

var (
	user32           = syscall.NewLazyDLL("user32.dll")
	pShowWindow      = user32.NewProc("ShowWindow")
	pGetWindowLongW  = user32.NewProc("GetWindowLongW")
	pSetWindowLongW  = user32.NewProc("SetWindowLongW")
	pSetWindowPos    = user32.NewProc("SetWindowPos")
	pMonitorFromWnd  = user32.NewProc("MonitorFromWindow")
	pGetMonitorInfoW = user32.NewProc("GetMonitorInfoW")
	pGetWindowRect   = user32.NewProc("GetWindowRect")
	pIsZoomed        = user32.NewProc("IsZoomed")
)

const (
	gwlStyle           = ^uintptr(15) // GWL_STYLE = -16
	wsOverlappedWindow = 0x00CF0000
	wsVisible          = 0x10000000
	swMaximize         = 3
	swpNoZOrder        = 0x0004
	swpFrameChanged    = 0x0020
	swpNoOwnerZOrder   = 0x0200
	monitorNearest     = 2
)

type rect struct{ L, T, R, B int32 }
type monitorInfo struct {
	Size    uint32
	Monitor rect
	Work    rect
	Flags   uint32
}

func runNative(u, dir string, files []string) (ok bool) {
	defer func() {
		if recover() != nil {
			ok = false
		}
	}()
	if v, err := webviewloader.GetInstalledVersion(); err != nil || v == "" {
		return false
	}
	os.Setenv("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", "--allow-file-access-from-files --disable-features=Translate")
	data := filepath.Join(os.Getenv("LOCALAPPDATA"), "PDFView", "WebView2")
	if os.Getenv("LOCALAPPDATA") == "" {
		data = filepath.Join(dir, "webview2")
	}
	os.MkdirAll(data, 0o755)
	w := webview2.NewWithOptions(webview2.WebViewOptions{
		AutoFocus: true,
		DataPath:  data,
		WindowOptions: webview2.WindowOptions{
			Title:  "PDFView",
			Width:  1500,
			Height: 920,
			IconId: 2, // rsrc: manifest 1, simge grubu 2
			Center: true,
		},
	})
	if w == nil {
		return false
	}
	defer w.Destroy()
	hwnd := uintptr(w.Window())
	pShowWindow.Call(hwnd, swMaximize)

	var full bool
	var saved rect
	var savedZoom uintptr
	w.Bind("pvFullscreen", func(on bool) bool {
		if on == full {
			return full
		}
		if on {
			savedZoom, _, _ = pIsZoomed.Call(hwnd)
			pGetWindowRect.Call(hwnd, uintptr(unsafe.Pointer(&saved)))
			style, _, _ := pGetWindowLongW.Call(hwnd, gwlStyle)
			pSetWindowLongW.Call(hwnd, gwlStyle, style&^wsOverlappedWindow|wsVisible)
			mon, _, _ := pMonitorFromWnd.Call(hwnd, monitorNearest)
			mi := monitorInfo{Size: uint32(unsafe.Sizeof(monitorInfo{}))}
			pGetMonitorInfoW.Call(mon, uintptr(unsafe.Pointer(&mi)))
			m := mi.Monitor
			pSetWindowPos.Call(hwnd, 0, uintptr(m.L), uintptr(m.T), uintptr(m.R-m.L), uintptr(m.B-m.T), swpNoZOrder|swpNoOwnerZOrder|swpFrameChanged)
		} else {
			style, _, _ := pGetWindowLongW.Call(hwnd, gwlStyle)
			pSetWindowLongW.Call(hwnd, gwlStyle, style|wsOverlappedWindow)
			pSetWindowPos.Call(hwnd, 0, uintptr(saved.L), uintptr(saved.T), uintptr(saved.R-saved.L), uintptr(saved.B-saved.T), swpNoZOrder|swpNoOwnerZOrder|swpFrameChanged)
			if savedZoom != 0 {
				pShowWindow.Call(hwnd, swMaximize)
			}
		}
		full = on
		return full
	})
	w.Bind("pvSetTitle", func(t string) bool { w.Dispatch(func() { w.SetTitle(t) }); return true })
	if fsb := startFsBridge(); fsb != nil {
		tmp := filepath.Join(dir, "is")
		os.MkdirAll(tmp, 0o755)
		fsb.allow(tmp)
		for _, f := range files {
			fsb.allow(f)
		}
		w.Bind("pvFsInfo", func() map[string]interface{} {
			return map[string]interface{}{"port": fsb.port, "token": fsb.token, "tmp": tmp}
		})
		w.Bind("pvOpenDialog", func(title, filter string, multi bool) []string {
			ps := openFiles(hwnd, title, filter, "", multi)
			for _, p := range ps {
				fsb.allow(p)
			}
			return ps
		})
		w.Bind("pvSaveDialog", func(name, start string) string {
			p := saveFile(hwnd, name, start)
			if p == "" || !fsb.allow(p) {
				return ""
			}
			return p
		})
		w.Bind("pvPickFolder", func(title string) string {
			p := pickFolder(hwnd, "", title)
			if p == "" || !fsb.allow(p) {
				return ""
			}
			return p
		})
		w.Bind("pvShowInFolder", func(p string) bool { return fsb.showInFolder(p) })
		// Office dönüştürmesi uzun sürer: arka planda çalışır, sonuç window.__pvOfficeDone(id, metin) ile bildirilir
		w.Bind("pvOffice", func(id, op, in, out string) bool {
			if op != "check" {
				if _, ok := fsb.inside(in); !ok {
					return false
				}
				if _, ok := fsb.inside(out); !ok {
					return false
				}
			}
			go func() {
				res := officeRun(op, in, out)
				js, _ := json.Marshal([]string{id, res})
				w.Dispatch(func() { w.Eval("window.__pvOfficeDone && window.__pvOfficeDone.apply(null," + string(js) + ")") })
			}()
			return true
		})
	}
	w.Init("window.__PDFVIEW_NATIVE__ = true;")
	w.SetTitle("PDFView")
	w.Navigate(u)
	w.Run()
	return true
}
