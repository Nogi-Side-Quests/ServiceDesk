//go:build windows

package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"syscall"
	"time"
	"unsafe"

	webview2 "github.com/jchv/go-webview2"
	"golang.org/x/sys/windows"
)

func init() { runtime.LockOSThread() } // the window must live on the main OS thread

var (
	user32   = windows.NewLazySystemDLL("user32.dll")
	shell32  = windows.NewLazySystemDLL("shell32.dll")
	ole32    = windows.NewLazySystemDLL("ole32.dll")
	pFindW   = user32.NewProc("FindWindowW")
	pShowW   = user32.NewProc("ShowWindow")
	pIsIconic = user32.NewProc("IsIconic")
	pSetFg   = user32.NewProc("SetForegroundWindow")
	pDestroy = user32.NewProc("DestroyWindow")
	pSendMsg = user32.NewProc("SendMessageW")
	pBrowse  = shell32.NewProc("SHBrowseForFolderW")
	pIDPath  = shell32.NewProc("SHGetPathFromIDListW")
	pCoInit  = ole32.NewProc("CoInitializeEx")
	pCoFree  = ole32.NewProc("CoTaskMemFree")

	mainHwnd uintptr
)

const winClass, winTitle = "webview", "DeskLite"

func findMainWindow() uintptr {
	c, _ := windows.UTF16PtrFromString(winClass)
	t, _ := windows.UTF16PtrFromString(winTitle)
	h, _, _ := pFindW.Call(uintptr(unsafe.Pointer(c)), uintptr(unsafe.Pointer(t)))
	return h
}

func bringToFront(h uintptr) {
	if r, _, _ := pIsIconic.Call(h); r != 0 {
		pShowW.Call(h, 9) // SW_RESTORE
	}
	pSetFg.Call(h)
}

func defaultDir() string {
	if p, err := windows.KnownFolderPath(windows.FOLDERID_Documents, 0); err == nil {
		return filepath.Join(p, "DeskLite")
	}
	return filepath.Join(os.Getenv("USERPROFILE"), "Documents", "DeskLite")
}

func openFolder(d string) error { return exec.Command("explorer.exe", d).Start() }

func main() {
	initPaths()

	name, _ := windows.UTF16PtrFromString(`Local\DeskLiteSingleInstance`)
	mx, err := windows.CreateMutex(nil, false, name)
	if err == windows.ERROR_ALREADY_EXISTS {
		// second launch: show the running window instead of opening another one
		if h := findMainWindow(); h != 0 {
			bringToFront(h)
		} else if b, e := os.ReadFile(portPath); e == nil {
			if p, e := strconv.Atoi(strings.TrimSpace(string(b))); e == nil {
				openEdge("http://127.0.0.1:" + strconv.Itoa(p) + "/")
			}
		}
		return
	}
	if mx != 0 {
		defer windows.CloseHandle(mx)
	}

	loadKv()
	loadUsers()
	if err := startServer(); err != nil {
		msgBox("DeskLite could not start its local server:\n" + err.Error())
		return
	}
	defer os.Remove(portPath)

	if os.Getenv("DESKLITE_EDGE") != "1" && runNative(appURL()) {
		return
	}

	// Fallback: no WebView2 runtime on this PC. Show the page in an Edge app window and
	// stay up while the page keeps pinging (every 15 s).
	openEdge(appURL())
	started := time.Now()
	for !pingTimedOut(started) {
		time.Sleep(time.Second)
	}
}

// runNative shows the page in DeskLite's own window. False when the WebView2 runtime is not usable.
func runNative(url string) bool {
	local, _ := os.UserCacheDir() // %LOCALAPPDATA%
	dp := filepath.Join(local, "DeskLite", "webview")
	os.MkdirAll(dp, 0o755)
	w := webview2.NewWithOptions(webview2.WebViewOptions{
		DataPath:  dp,
		AutoFocus: true,
		WindowOptions: webview2.WindowOptions{
			Title: winTitle, Width: 1360, Height: 900, IconId: 1, Center: true,
		},
	})
	if w == nil {
		if h := findMainWindow(); h != 0 { // the empty frame left behind by the failed attempt
			pDestroy.Call(h)
		}
		return false
	}
	defer w.Destroy()
	mainHwnd = uintptr(w.Window())
	w.SetSize(900, 600, webview2.HintMin)
	w.Navigate(url)
	w.Run()
	return true
}

func openEdge(url string) {
	pf86, pf := os.Getenv("ProgramFiles(x86)"), os.Getenv("ProgramFiles")
	for _, exe := range []string{
		filepath.Join(pf86, `Microsoft\Edge\Application\msedge.exe`),
		filepath.Join(pf, `Microsoft\Edge\Application\msedge.exe`),
		filepath.Join(pf, `Google\Chrome\Application\chrome.exe`),
		filepath.Join(pf86, `Google\Chrome\Application\chrome.exe`),
	} {
		if len(exe) > 12 && exists(exe) {
			prof := filepath.Join(appDir, "profile")
			if exec.Command(exe, "--app="+url, "--user-data-dir="+prof, "--no-first-run",
				"--no-default-browser-check", "--window-size=1320,900").Start() == nil {
				return
			}
		}
	}
	exec.Command("rundll32", "url.dll,FileProtocolHandler", url).Start()
}

func msgBox(text string) {
	t, _ := windows.UTF16PtrFromString(text)
	c, _ := windows.UTF16PtrFromString("DeskLite")
	windows.MessageBox(0, t, c, 0x10)
}

// ---------- folder picker (shell dialog, like WinForms FolderBrowserDialog) ----------

type browseInfo struct {
	hwndOwner      uintptr
	pidlRoot       uintptr
	pszDisplayName *uint16
	lpszTitle      *uint16
	ulFlags        uint32
	lpfn           uintptr
	lParam         uintptr
	iImage         int32
}

var browseCB = syscall.NewCallback(func(hwnd, msg, lp, data uintptr) uintptr {
	if msg == 1 && data != 0 { // BFFM_INITIALIZED -> BFFM_SETSELECTIONW
		pSendMsg.Call(hwnd, 0x0400+103, 1, data)
	}
	return 0
})

func pickFolder(start string) (string, error) {
	type result struct {
		dir string
		err error
	}
	ch := make(chan result, 1)
	go func() {
		runtime.LockOSThread()
		defer runtime.UnlockOSThread()
		pCoInit.Call(0, 2) // COINIT_APARTMENTTHREADED, needed by the new-style dialog
		disp := make([]uint16, 260)
		title, _ := windows.UTF16PtrFromString("Choose the DeskLite data folder (tickets, knowledge base, CMDB)")
		sp, _ := windows.UTF16PtrFromString(start)
		bi := browseInfo{
			hwndOwner:      mainHwnd,
			pszDisplayName: &disp[0],
			lpszTitle:      title,
			ulFlags:        0x0001 | 0x0010 | 0x0040, // RETURNONLYFSDIRS | EDITBOX | NEWDIALOGSTYLE
			lpfn:           browseCB,
			lParam:         uintptr(unsafe.Pointer(sp)),
		}
		pidl, _, _ := pBrowse.Call(uintptr(unsafe.Pointer(&bi)))
		runtime.KeepAlive(sp)
		if pidl == 0 {
			ch <- result{}
			return
		}
		defer pCoFree.Call(pidl)
		buf := make([]uint16, 1024)
		if r, _, _ := pIDPath.Call(pidl, uintptr(unsafe.Pointer(&buf[0]))); r == 0 {
			ch <- result{err: errNotFS}
			return
		}
		ch <- result{dir: windows.UTF16ToString(buf)}
	}()
	r := <-ch
	return r.dir, r.err
}

var errNotFS = &os.PathError{Op: "pick", Path: "", Err: syscall.Errno(0x57)}
