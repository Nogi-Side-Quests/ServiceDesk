// DeskLite - personal, local service-desk host (tickets, knowledge base, CMDB).
// One exe: serves the page on 127.0.0.1 (random port, per-run token) and shows it in its own
// window (WebView2 runtime that ships with Edge/Windows). Falls back to an Edge app window
// only when the WebView2 runtime is missing.
// Data: <data folder>\events.jsonl (append-only), attachments\, backups\, notes\, exports\
// Settings and users: %APPDATA%\DeskLite\settings.json, users.json. Nothing leaves the machine.
package main

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha1"
	"crypto/subtle"
	"embed"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

//go:embed ui/index.html ui/style.css ui/app.js
var uiFS embed.FS

var (
	appDir, kvPath, portPath, usersPath, exeDir string
	token                                      string
	port                                       int

	kvMu sync.Mutex
	kv   = map[string]string{}

	logMu sync.Mutex

	authMu    sync.Mutex
	users     []*userRec
	cur       *userRec
	fails     int
	lockUntil time.Time

	pingMu   sync.Mutex
	lastPing = time.Now()
	pingSeen bool
)

type userRec struct {
	N string `json:"n"`
	T string `json:"t"`
	S string `json:"s"`
	H string `json:"h"`
}

type usersFile struct {
	Users []*userRec `json:"users"`
}

type obj = map[string]interface{}

// ---------- start-up ----------

func initPaths() {
	if over := os.Getenv("DESKLITE_DATA"); over != "" {
		appDir = over
	} else {
		cfg, err := os.UserConfigDir() // %APPDATA% on Windows
		if err != nil {
			cfg = "."
		}
		appDir = filepath.Join(cfg, "DeskLite")
	}
	os.MkdirAll(appDir, 0o755)
	kvPath = filepath.Join(appDir, "settings.json")
	portPath = filepath.Join(appDir, "port.txt")
	usersPath = filepath.Join(appDir, "users.json")
	if exe, err := os.Executable(); err == nil {
		exeDir = filepath.Dir(exe)
	}
	b := make([]byte, 16)
	rand.Read(b)
	token = hex.EncodeToString(b)
}

// startServer listens on a random loopback port and serves in the background.
func startServer() error {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return err
	}
	port = ln.Addr().(*net.TCPAddr).Port
	os.WriteFile(portPath, []byte(strconv.Itoa(port)), 0o644)
	go http.Serve(ln, http.HandlerFunc(handle))
	return nil
}

func appURL() string { return "http://127.0.0.1:" + strconv.Itoa(port) + "/" }

// ---------- settings store ----------

func loadKv() {
	b, err := os.ReadFile(kvPath)
	if err != nil {
		return
	}
	var d map[string]interface{}
	if json.Unmarshal(trimBOM(b), &d) != nil {
		return
	}
	for k, v := range d {
		if v == nil {
			continue
		}
		if s, ok := v.(string); ok {
			kv[k] = s
		} else {
			j, _ := json.Marshal(v)
			kv[k] = string(j)
		}
	}
}

func saveKvLocked() error {
	b, _ := json.Marshal(kv)
	return writeAtomic(kvPath, b)
}

func writeAtomic(path string, b []byte) error {
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, b, 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, path) // replaces atomically on Windows too (MoveFileEx REPLACE_EXISTING)
}

func trimBOM(b []byte) []byte {
	if len(b) >= 3 && b[0] == 0xEF && b[1] == 0xBB && b[2] == 0xBF {
		return b[3:]
	}
	return b
}

func dataDir() string {
	kvMu.Lock()
	d := kv["_dir"]
	kvMu.Unlock()
	if d == "" {
		d = defaultDir()
	}
	os.MkdirAll(d, 0o755)
	return d
}

func sub(name string) string {
	p := filepath.Join(dataDir(), name)
	os.MkdirAll(p, 0o755)
	return p
}

// ---------- http ----------

func send(w http.ResponseWriter, code int, ctype string, body []byte) {
	w.Header().Set("Content-Type", ctype)
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Length", strconv.Itoa(len(body)))
	w.WriteHeader(code)
	w.Write(body)
}

func sendText(w http.ResponseWriter, code int, s string) {
	send(w, code, "text/plain; charset=utf-8", []byte(s))
}

func sendJSON(w http.ResponseWriter, v interface{}) {
	b, err := json.Marshal(v)
	if err != nil {
		b, _ = json.Marshal(obj{"ok": false, "err": err.Error()})
	}
	send(w, 200, "application/json; charset=utf-8", b)
}

// uiFile returns a page file. A file in the "ui" folder next to the exe wins over the
// embedded copy, so the page can be edited without a rebuild.
func uiFile(name string) ([]byte, error) {
	if exeDir != "" {
		if b, err := os.ReadFile(filepath.Join(exeDir, "ui", name)); err == nil {
			return trimBOM(b), nil
		}
	}
	b, err := uiFS.ReadFile("ui/" + name)
	return trimBOM(b), err
}

func handle(w http.ResponseWriter, r *http.Request) {
	defer func() {
		if e := recover(); e != nil {
			sendJSON(w, obj{"ok": false, "err": fmt.Sprint(e)})
		}
	}()
	if r.Host != "127.0.0.1:"+strconv.Itoa(port) {
		sendText(w, 403, "forbidden")
		return
	}
	path := r.URL.Path

	if r.Method == "GET" {
		switch path {
		case "/":
			html, err := uiFile("index.html")
			if err != nil {
				sendText(w, 500, err.Error())
				return
			}
			kvMu.Lock()
			kc := make(map[string]string, len(kv))
			for k, v := range kv {
				kc[k] = v
			}
			kvMu.Unlock()
			boot := obj{"token": token, "kv": kc, "dir": dataDir(), "user": os.Getenv("USERNAME")}
			bj, _ := json.Marshal(boot) // Go escapes < > & as \u003c \u003e \u0026
			page := string(html)
			if i := strings.Index(page, "<head>"); i >= 0 {
				page = page[:i+6] + "<script>window.__BOOT=" + string(bj) + ";</script>" + page[i+6:]
			}
			send(w, 200, "text/html; charset=utf-8", []byte(page))
			return
		case "/style.css", "/app.js":
			b, err := uiFile(path[1:])
			if err != nil {
				sendText(w, 404, "not found")
				return
			}
			ct := "application/javascript; charset=utf-8"
			if strings.HasSuffix(path, ".css") {
				ct = "text/css; charset=utf-8"
			}
			send(w, 200, ct, b)
			return
		case "/api/file":
			if r.URL.Query().Get("t") != token {
				sendText(w, 403, "forbidden")
				return
			}
			f := r.URL.Query().Get("f")
			if f != safeName(f) {
				sendText(w, 400, "bad name")
				return
			}
			fp := filepath.Join(sub("attachments"), f)
			b, err := os.ReadFile(fp)
			if err != nil {
				sendText(w, 404, "not found")
				return
			}
			w.Header().Set("Content-Disposition", "inline")
			send(w, 200, mimeOf(fp), b)
			return
		}
	}
	if r.Method != "POST" || !strings.HasPrefix(path, "/api/") {
		sendText(w, 404, "not found")
		return
	}
	if r.Header.Get("X-Token") != token {
		sendText(w, 403, "forbidden")
		return
	}
	body, _ := io.ReadAll(r.Body)
	a := obj{}
	if len(body) > 0 {
		if err := json.Unmarshal(body, &a); err != nil || a == nil {
			sendJSON(w, obj{"ok": false, "err": "bad request: " + errStr(err)})
			return
		}
	}

	authMu.Lock()
	signedIn := cur != nil
	authMu.Unlock()
	if path != "/api/ping" && path != "/api/kv" && !strings.HasPrefix(path, "/api/auth/") && !signedIn {
		sendJSON(w, obj{"ok": false, "err": "locked", "locked": true})
		return
	}

	var res interface{}
	switch path {
	case "/api/auth/state":
		res = authState()
	case "/api/auth/create":
		res = authCreate(a)
	case "/api/auth/login":
		res = authLogin(a)
	case "/api/auth/logout":
		authMu.Lock()
		cur = nil
		authMu.Unlock()
		res = obj{"ok": true}
	case "/api/auth/passwd":
		res = authPasswd(a)
	case "/api/auth/profile":
		res = authProfile(a)
	case "/api/auth/delete":
		res = authDelete(a)
	case "/api/ping":
		pingMu.Lock()
		lastPing, pingSeen = time.Now(), true
		pingMu.Unlock()
		res = obj{"ok": true}
	case "/api/kv":
		res = apiKv(a)
	case "/api/load":
		res = apiLoad()
	case "/api/append":
		res = apiAppend(a)
	case "/api/attach":
		res = apiAttach(a)
	case "/api/write":
		res = apiWrite(a)
	case "/api/backup":
		res = apiBackup(true)
	case "/api/pick":
		res = apiPick()
	case "/api/setdir":
		res = apiSetDir(a)
	case "/api/clear":
		res = apiClear()
	case "/api/open":
		res = apiOpen(a)
	default:
		sendText(w, 404, "not found")
		return
	}
	sendJSON(w, res)
}

func errStr(err error) string {
	if err == nil {
		return ""
	}
	return err.Error()
}

func fail(err error) obj { return obj{"ok": false, "err": err.Error()} }

func str(a obj, k string) string {
	if v, ok := a[k].(string); ok {
		return v
	}
	return ""
}

func mimeOf(file string) string {
	switch strings.ToLower(filepath.Ext(file)) {
	case ".txt", ".log", ".cfg", ".conf":
		return "text/plain; charset=utf-8"
	case ".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".svg", ".pdf":
		return mime.TypeByExtension(strings.ToLower(filepath.Ext(file)))
	}
	return "application/octet-stream"
}

// ---------- users (password gate, enforced here, not only in the page) ----------
// Same users.json format and hash as the C# build: PBKDF2-HMAC-SHA1, 100000 rounds, 32 bytes.

func loadUsers() {
	b, err := os.ReadFile(usersPath)
	if err != nil {
		return
	}
	var f usersFile
	if json.Unmarshal(trimBOM(b), &f) == nil && f.Users != nil {
		users = f.Users
	}
}

func saveUsers() error {
	b, _ := json.Marshal(usersFile{Users: users})
	return writeAtomic(usersPath, b)
}

func pbkdf2SHA1(pw, salt []byte, iter, keyLen int) []byte {
	prf := hmac.New(sha1.New, pw)
	var out []byte
	for block := 1; len(out) < keyLen; block++ {
		prf.Reset()
		prf.Write(salt)
		prf.Write([]byte{byte(block >> 24), byte(block >> 16), byte(block >> 8), byte(block)})
		u := prf.Sum(nil)
		t := append([]byte(nil), u...)
		for i := 1; i < iter; i++ {
			prf.Reset()
			prf.Write(u)
			u = prf.Sum(u[:0])
			for j := range t {
				t[j] ^= u[j]
			}
		}
		out = append(out, t...)
	}
	return out[:keyLen]
}

func hashPw(pw string, salt []byte) string {
	return base64.StdEncoding.EncodeToString(pbkdf2SHA1([]byte(pw), salt, 100000, 32))
}

func newSalt() []byte {
	s := make([]byte, 16)
	rand.Read(s)
	return s
}

func findUser(name string) *userRec {
	for _, u := range users {
		if strings.EqualFold(u.N, name) {
			return u
		}
	}
	return nil
}

func checkPw(u *userRec, pw string) bool {
	if u == nil {
		return false
	}
	salt, err := base64.StdEncoding.DecodeString(u.S)
	if err != nil {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(hashPw(pw, salt)), []byte(u.H)) == 1
}

func pub(u *userRec) interface{} {
	if u == nil {
		return nil
	}
	return obj{"n": u.N, "t": u.T}
}

func authState() obj {
	authMu.Lock()
	defer authMu.Unlock()
	list := []interface{}{}
	for _, u := range users {
		list = append(list, pub(u))
	}
	return obj{"ok": true, "setup": len(users) == 0, "users": list, "user": pub(cur)}
}

func authCreate(a obj) obj {
	authMu.Lock()
	defer authMu.Unlock()
	if len(users) > 0 && cur == nil {
		return obj{"ok": false, "err": "locked", "locked": true}
	}
	name, team, pw := strings.TrimSpace(str(a, "name")), strings.TrimSpace(str(a, "team")), str(a, "pw")
	if n := len([]rune(name)); n < 2 || n > 40 {
		return obj{"ok": false, "err": "name must be 2-40 characters"}
	}
	if len([]rune(pw)) < 8 {
		return obj{"ok": false, "err": "password must be at least 8 characters"}
	}
	if findUser(name) != nil {
		return obj{"ok": false, "err": "user already exists"}
	}
	salt := newSalt()
	u := &userRec{N: name, T: team, S: base64.StdEncoding.EncodeToString(salt), H: hashPw(pw, salt)}
	users = append(users, u)
	if err := saveUsers(); err != nil {
		users = users[:len(users)-1]
		return fail(err)
	}
	if cur == nil {
		cur = u
	}
	return obj{"ok": true, "user": pub(u)}
}

func authLogin(a obj) obj {
	authMu.Lock()
	if time.Now().Before(lockUntil) {
		secs := int(time.Until(lockUntil).Seconds())
		authMu.Unlock()
		return obj{"ok": false, "err": "too many attempts, wait " + strconv.Itoa(secs) + " seconds"}
	}
	u := findUser(str(a, "name"))
	if !checkPw(u, str(a, "pw")) {
		fails++
		if fails >= 5 {
			lockUntil = time.Now().Add(60 * time.Second)
			fails = 0
		}
		authMu.Unlock()
		time.Sleep(800 * time.Millisecond)
		return obj{"ok": false, "err": "wrong user or password"}
	}
	fails = 0
	cur = u
	authMu.Unlock()
	return obj{"ok": true, "user": pub(u)}
}

func authPasswd(a obj) obj {
	authMu.Lock()
	defer authMu.Unlock()
	if cur == nil {
		return obj{"ok": false, "err": "locked", "locked": true}
	}
	if !checkPw(cur, str(a, "old")) {
		return obj{"ok": false, "err": "current password is wrong"}
	}
	np := str(a, "new")
	if len([]rune(np)) < 8 {
		return obj{"ok": false, "err": "password must be at least 8 characters"}
	}
	salt := newSalt()
	cur.S, cur.H = base64.StdEncoding.EncodeToString(salt), hashPw(np, salt)
	if err := saveUsers(); err != nil {
		return fail(err)
	}
	return obj{"ok": true}
}

func authProfile(a obj) obj {
	authMu.Lock()
	defer authMu.Unlock()
	if cur == nil {
		return obj{"ok": false, "err": "locked", "locked": true}
	}
	cur.T = strings.TrimSpace(str(a, "team"))
	if err := saveUsers(); err != nil {
		return fail(err)
	}
	return obj{"ok": true, "user": pub(cur)}
}

func authDelete(a obj) obj {
	authMu.Lock()
	defer authMu.Unlock()
	if cur == nil {
		return obj{"ok": false, "err": "locked", "locked": true}
	}
	if !checkPw(cur, str(a, "pw")) {
		return obj{"ok": false, "err": "your password is wrong"}
	}
	u := findUser(str(a, "name"))
	if u == nil {
		return obj{"ok": false, "err": "no such user"}
	}
	if u == cur {
		return obj{"ok": false, "err": "you cannot delete yourself"}
	}
	for i, x := range users {
		if x == u {
			users = append(users[:i], users[i+1:]...)
			break
		}
	}
	if err := saveUsers(); err != nil {
		return fail(err)
	}
	return obj{"ok": true}
}

// ---------- settings api ----------

func apiKv(a obj) obj {
	k := str(a, "k")
	if k == "" || strings.HasPrefix(k, "_") {
		return obj{"ok": false, "err": "bad key"}
	}
	kvMu.Lock()
	defer kvMu.Unlock()
	if v, ok := a["v"].(string); ok {
		kv[k] = v
	} else {
		delete(kv, k)
	}
	if err := saveKvLocked(); err != nil {
		return fail(err)
	}
	return obj{"ok": true}
}

// ---------- files ----------

func safeName(n string) string {
	n = strings.Map(func(r rune) rune {
		if r < 32 || strings.ContainsRune(`<>:"/\|?*`, r) {
			return '_'
		}
		return r
	}, n)
	n = strings.TrimRight(strings.TrimSpace(n), ".")
	if r := []rune(n); len(r) > 150 {
		ext := []rune(filepath.Ext(n))
		if len(ext) > 20 {
			ext = nil
		}
		n = string(r[:150-len(ext)]) + string(ext)
	}
	if n == "" {
		return "file"
	}
	return n
}

func exists(p string) bool { _, err := os.Stat(p); return err == nil }

func uniquePath(dir, name string) (string, error) {
	p := filepath.Join(dir, name)
	if !exists(p) {
		return p, nil
	}
	ext := filepath.Ext(name)
	base := strings.TrimSuffix(name, ext)
	for i := 2; i < 1000; i++ {
		p = filepath.Join(dir, base+" ("+strconv.Itoa(i)+")"+ext)
		if !exists(p) {
			return p, nil
		}
	}
	return "", errors.New("too many files with the same name")
}

func apiAttach(a obj) obj {
	data := str(a, "data")
	comma := strings.IndexByte(data, ',')
	if data == "" {
		return obj{"ok": false, "err": "no data"}
	}
	if comma < 0 {
		return obj{"ok": false, "err": "bad data"}
	}
	b, err := base64.StdEncoding.DecodeString(data[comma+1:])
	if err != nil {
		return fail(err)
	}
	rb := make([]byte, 2)
	rand.Read(rb)
	stored := safeName(time.Now().Format("20060102150405") + "-" + hex.EncodeToString(rb) + "-" + safeName(str(a, "name")))
	if err := os.WriteFile(filepath.Join(sub("attachments"), stored), b, 0o644); err != nil {
		return fail(err)
	}
	return obj{"ok": true, "stored": stored}
}

func apiWrite(a obj) obj {
	s := str(a, "sub")
	if s != "notes" && s != "exports" {
		return obj{"ok": false, "err": "bad folder"}
	}
	dir := sub(s)
	text := str(a, "text")
	bom, _ := a["bom"].(bool)
	target, err := uniquePath(dir, safeName(str(a, "name")))
	if err != nil {
		return fail(err)
	}
	b := []byte(text)
	if bom {
		b = append([]byte{0xEF, 0xBB, 0xBF}, b...)
	}
	if err := os.WriteFile(target, b, 0o644); err != nil {
		return fail(err)
	}
	return obj{"ok": true, "dir": dir, "name": filepath.Base(target)}
}

// ---------- event log ----------

func logPath() string { return filepath.Join(dataDir(), "events.jsonl") }

func apiLoad() obj {
	logMu.Lock()
	defer logMu.Unlock()
	backupLocked(false)
	b, err := os.ReadFile(logPath())
	if err != nil && !os.IsNotExist(err) {
		return fail(err)
	}
	return obj{"ok": true, "text": string(trimBOM(b)), "dir": dataDir()}
}

func apiAppend(a obj) obj {
	lines, _ := a["lines"].([]interface{})
	if lines == nil {
		return obj{"ok": false, "err": "no lines"}
	}
	var sb strings.Builder
	for _, o := range lines {
		l, _ := o.(string)
		if l == "" {
			continue
		}
		l = strings.NewReplacer("\r", " ", "\n", " ").Replace(l)
		sb.WriteString(l)
		sb.WriteByte('\n')
	}
	if sb.Len() == 0 {
		return obj{"ok": true}
	}
	logMu.Lock()
	defer logMu.Unlock()
	f, err := os.OpenFile(logPath(), os.O_RDWR|os.O_CREATE, 0o644)
	if err != nil {
		return fail(err)
	}
	defer f.Close()
	end, err := f.Seek(0, io.SeekEnd)
	if err != nil {
		return fail(err)
	}
	if end > 0 { // repair a half-written last line
		last := make([]byte, 1)
		if _, err := f.ReadAt(last, end-1); err == nil && last[0] != '\n' {
			if _, err := f.WriteAt([]byte{'\n'}, end); err != nil {
				return fail(err)
			}
			end++
		}
	}
	if _, err := f.WriteAt([]byte(sb.String()), end); err != nil {
		return fail(err)
	}
	if err := f.Sync(); err != nil {
		return fail(err)
	}
	return obj{"ok": true}
}

func apiBackup(force bool) obj {
	logMu.Lock()
	defer logMu.Unlock()
	return backupLocked(force)
}

// daily automatic backup of the log (once per day, keeps 30); force = also a manual copy with a time stamp
func backupLocked(force bool) obj {
	p := logPath()
	if !exists(p) {
		return obj{"ok": true, "name": nil}
	}
	dir := sub("backups")
	now := time.Now()
	name := "events-" + now.Format("20060102")
	if force {
		name += "-" + now.Format("150405")
	}
	name += ".jsonl"
	target := filepath.Join(dir, name)
	if !exists(target) {
		b, err := os.ReadFile(p)
		if err != nil {
			return fail(err)
		}
		if err := os.WriteFile(target, b, 0o644); err != nil {
			return fail(err)
		}
	}
	all, _ := filepath.Glob(filepath.Join(dir, "events-*.jsonl"))
	sort.Strings(all)
	for i := 0; i < len(all)-30; i++ {
		os.Remove(all[i])
	}
	return obj{"ok": true, "name": name}
}

// ---------- data folder ----------

func setDir(d string) obj {
	kvMu.Lock()
	kv["_dir"] = d
	err := saveKvLocked()
	kvMu.Unlock()
	if err != nil {
		return fail(err)
	}
	return obj{"ok": true, "dir": d}
}

func apiPick() obj {
	chosen, err := pickFolder(dataDir())
	if err != nil {
		return fail(err)
	}
	if chosen == "" {
		return obj{"ok": true, "dir": nil}
	}
	if err := os.MkdirAll(chosen, 0o755); err != nil {
		return fail(err)
	}
	return setDir(chosen)
}

func apiSetDir(a obj) obj {
	d := strings.Trim(strings.TrimSpace(str(a, "dir")), `"`)
	if len([]rune(d)) < 3 {
		return obj{"ok": false, "err": "empty path"}
	}
	d, err := filepath.Abs(d)
	if err != nil {
		return fail(err)
	}
	if err := os.MkdirAll(d, 0o755); err != nil {
		return fail(err)
	}
	probe := filepath.Join(d, ".write-test")
	if err := os.WriteFile(probe, []byte("x"), 0o644); err != nil {
		return fail(err)
	}
	os.Remove(probe)
	return setDir(d)
}

func apiClear() obj {
	kvMu.Lock()
	delete(kv, "_dir")
	err := saveKvLocked()
	kvMu.Unlock()
	if err != nil {
		return fail(err)
	}
	return obj{"ok": true, "dir": defaultDir()}
}

func apiOpen(a obj) obj {
	s := str(a, "sub")
	d := dataDir()
	switch s {
	case "notes", "exports", "attachments", "backups":
		d = sub(s)
	}
	if err := openFolder(d); err != nil {
		return fail(err)
	}
	return obj{"ok": true}
}

// pingTimedOut reports whether the page stopped pinging (used only with the Edge fallback window).
func pingTimedOut(started time.Time) bool {
	pingMu.Lock()
	defer pingMu.Unlock()
	if !pingSeen {
		return time.Since(started) > 90*time.Second // page never connected
	}
	return time.Since(lastPing) > 3*time.Minute
}
