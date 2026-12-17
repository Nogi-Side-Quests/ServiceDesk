// DeskLite - personal, local service-desk host (tickets, knowledge base, CMDB).
// Compiles with the csc.exe that ships with Windows (.NET Framework 4.x, C# 5). No SDK needed.
// Serves the embedded index.html on 127.0.0.1 (random port, per-run token) and opens it in an Edge app window.
// Data: <data folder>\events.jsonl (append-only), attachments\, backups\, notes\, exports\
// Settings: %APPDATA%\DeskLite\settings.json. Nothing leaves the machine.
using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using System.Runtime.CompilerServices;
#if WV2
using System.Drawing;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
#endif

static class Program
{
    static string AppDir, KvPath, PortPath, Token, Html;
    static Dictionary<string, string> Kv = new Dictionary<string, string>();
    static readonly object Gate = new object();      // settings
    static readonly object LogGate = new object();   // event log
    static HttpListener Listener;
    static int Port;
    static DateTime LastPing = DateTime.UtcNow;
    static bool PingSeen;
    static EventWaitHandle ShowEvent;
    static List<UserRec> Users = new List<UserRec>();
    static UserRec Cur;
    static int Fails;
    static DateTime LockUntil = DateTime.MinValue;
    static string UsersPath;
    static readonly JavaScriptSerializer Js = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };

    [STAThread]
    static void Main()
    {
        string over = Environment.GetEnvironmentVariable("DESKLITE_DATA");
        AppDir = !string.IsNullOrEmpty(over) ? over : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "DeskLite");
        Directory.CreateDirectory(AppDir);
        KvPath = Path.Combine(AppDir, "settings.json");
        PortPath = Path.Combine(AppDir, "port.txt");
        UsersPath = Path.Combine(AppDir, "users.json");
        bool noWindow = Environment.GetEnvironmentVariable("DESKLITE_NOWINDOW") == "1";
        if (!noWindow) Application.EnableVisualStyles();

        bool first;
        using (Mutex mx = new Mutex(true, "Local\\DeskLiteSingleInstance" + (over != null ? "T" : ""), out first))
        {
            if (!first)
            {
                bool signaled = false;
                try { EventWaitHandle ev = EventWaitHandle.OpenExisting("Local\\DeskLiteShow" + (over != null ? "T" : "")); ev.Set(); signaled = true; } catch (Exception) { }
                if (!signaled) { try { OpenWindow(int.Parse(File.ReadAllText(PortPath).Trim())); } catch (Exception) { } }
                return;
            }

            LoadKv();
            LoadUsers();
            using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("index.html"))
            using (StreamReader r = new StreamReader(s, new UTF8Encoding(false)))
                Html = r.ReadToEnd().TrimStart((char)0xFEFF);

            byte[] tb = new byte[16];
            using (RandomNumberGenerator rng = RandomNumberGenerator.Create()) rng.GetBytes(tb);
            Token = BitConverter.ToString(tb).Replace("-", "").ToLowerInvariant();

            TcpListener probe = new TcpListener(IPAddress.Loopback, 0);
            probe.Start();
            Port = ((IPEndPoint)probe.LocalEndpoint).Port;
            probe.Stop();
            Listener = new HttpListener();
            Listener.Prefixes.Add("http://127.0.0.1:" + Port + "/");
            Listener.Start();
            File.WriteAllText(PortPath, Port.ToString());

            Thread loop = new Thread(AcceptLoop);
            loop.IsBackground = true;
            loop.Start();

            ShowEvent = new EventWaitHandle(false, EventResetMode.AutoReset, "Local\\DeskLiteShow" + (over != null ? "T" : ""));
            if (!noWindow && Environment.GetEnvironmentVariable("DESKLITE_EDGE") != "1")
            {
                bool shown = false;
                try { shown = RunNative("http://127.0.0.1:" + Port + "/"); } catch (Exception) { shown = false; }
                if (shown)
                {
                    try { Listener.Stop(); } catch (Exception) { }
                    try { File.Delete(PortPath); } catch (Exception) { }
                    return;
                }
            }

            Process win = noWindow ? null : OpenWindow(Port);
            DateTime started = DateTime.UtcNow;
            while (true)
            {
                Thread.Sleep(1000);
                if (win != null && win.HasExited && (DateTime.UtcNow - started).TotalSeconds > 8) break;
                if (PingSeen && (DateTime.UtcNow - LastPing).TotalMinutes > 3) break;
            }
            try { Listener.Stop(); } catch (Exception) { }
            try { File.Delete(PortPath); } catch (Exception) { }
        }
    }

    // ---------- window ----------
    // Own native window (WebView2). Returns false when it cannot be used, then the Edge app window is the fallback.
    [MethodImpl(MethodImplOptions.NoInlining)]
    static bool RunNative(string url)
    {
#if WV2
        string ud = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "DeskLite", "webview");
        Directory.CreateDirectory(ud);
        return NativeWindow.Run(url, ud, ShowEvent);
#else
        return false;
#endif
    }

    static Process OpenWindow(int port)
    {
        string url = "http://127.0.0.1:" + port + "/";
        string pf86 = Environment.GetEnvironmentVariable("ProgramFiles(x86)") ?? "";
        string pf = Environment.GetEnvironmentVariable("ProgramFiles") ?? "";
        string[] cands = new string[] {
            Path.Combine(pf86, @"Microsoft\Edge\Application\msedge.exe"),
            Path.Combine(pf, @"Microsoft\Edge\Application\msedge.exe"),
            Path.Combine(pf, @"Google\Chrome\Application\chrome.exe"),
            Path.Combine(pf86, @"Google\Chrome\Application\chrome.exe")
        };
        foreach (string exe in cands)
        {
            if (exe.Length > 12 && File.Exists(exe))
            {
                string prof = Path.Combine(AppDir, "profile");
                ProcessStartInfo psi = new ProcessStartInfo(exe,
                    "--app=" + url + " --user-data-dir=\"" + prof + "\" --no-first-run --no-default-browser-check --window-size=1320,900");
                psi.UseShellExecute = false;
                try { return Process.Start(psi); } catch (Exception) { }
            }
        }
        try { Process.Start(url); } catch (Exception) { }
        return null;
    }

    // ---------- settings store ----------
    static void LoadKv()
    {
        try
        {
            if (File.Exists(KvPath))
            {
                Dictionary<string, object> d = Js.DeserializeObject(File.ReadAllText(KvPath, Encoding.UTF8)) as Dictionary<string, object>;
                if (d != null) foreach (KeyValuePair<string, object> p in d) if (p.Value != null) Kv[p.Key] = p.Value.ToString();
            }
        }
        catch (Exception) { Kv = new Dictionary<string, string>(); }
    }

    static void SaveKvLocked()
    {
        string tmp = KvPath + ".tmp";
        File.WriteAllText(tmp, Js.Serialize(Kv), new UTF8Encoding(false));
        if (File.Exists(KvPath)) File.Replace(tmp, KvPath, null); else File.Move(tmp, KvPath);
    }

    static string DefaultDir()
    {
        return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "DeskLite");
    }

    static string DataDir()
    {
        string d;
        lock (Gate) { Kv.TryGetValue("_dir", out d); }
        if (string.IsNullOrEmpty(d)) d = DefaultDir();
        Directory.CreateDirectory(d);
        return d;
    }

    static string Sub(string name)
    {
        string p = Path.Combine(DataDir(), name);
        Directory.CreateDirectory(p);
        return p;
    }

    // ---------- http ----------
    static void AcceptLoop()
    {
        while (true)
        {
            HttpListenerContext c;
            try { c = Listener.GetContext(); } catch (Exception) { return; }
            ThreadPool.QueueUserWorkItem(delegate(object o) { Handle((HttpListenerContext)o); }, c);
        }
    }

    static void SendBytes(HttpListenerResponse res, int code, string type, byte[] b)
    {
        res.StatusCode = code;
        res.ContentType = type;
        res.Headers["Cache-Control"] = "no-store";
        res.ContentLength64 = b.Length;
        res.OutputStream.Write(b, 0, b.Length);
        res.OutputStream.Close();
    }

    static void Send(HttpListenerResponse res, int code, string type, string body)
    {
        SendBytes(res, code, type + "; charset=utf-8", new UTF8Encoding(false).GetBytes(body));
    }

    static string Json(object o) { return Js.Serialize(o); }

    static string Mime(string file)
    {
        switch (Path.GetExtension(file).ToLowerInvariant())
        {
            case ".png": return "image/png";
            case ".jpg": case ".jpeg": return "image/jpeg";
            case ".gif": return "image/gif";
            case ".webp": return "image/webp";
            case ".bmp": return "image/bmp";
            case ".svg": return "image/svg+xml";
            case ".pdf": return "application/pdf";
            case ".txt": case ".log": case ".cfg": case ".conf": return "text/plain; charset=utf-8";
            default: return "application/octet-stream";
        }
    }

    static string ReadRes(string name)
    {
        using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
        {
            if (s == null) return null;
            using (StreamReader r = new StreamReader(s, new UTF8Encoding(false)))
                return r.ReadToEnd().TrimStart((char)0xFEFF);
        }
    }

    static void Handle(HttpListenerContext c)
    {
        try
        {
            HttpListenerRequest req = c.Request;
            HttpListenerResponse res = c.Response;
            if (req.Headers["Host"] != "127.0.0.1:" + Port) { Send(res, 403, "text/plain", "forbidden"); return; }
            string path = req.Url.AbsolutePath;

            if (req.HttpMethod == "GET" && path == "/")
            {
                Dictionary<string, object> boot = new Dictionary<string, object>();
                boot["token"] = Token;
                lock (Gate) { boot["kv"] = new Dictionary<string, string>(Kv); }
                boot["dir"] = DataDir();
                boot["user"] = Environment.UserName;
                string bj = Json(boot).Replace("<", "\\u003c").Replace(">", "\\u003e").Replace("&", "\\u0026");
                int h = Html.IndexOf("<head>", StringComparison.Ordinal);
                string page = h >= 0 ? Html.Insert(h + 6, "<script>window.__BOOT=" + bj + ";</script>") : Html;
                Send(res, 200, "text/html", page);
                return;
            }
            if (req.HttpMethod == "GET" && (path == "/style.css" || path == "/app.js"))
            {
                string rn = path.Substring(1);
                string txt = ReadRes(rn);
                if (txt == null) { Send(res, 404, "text/plain", "not found"); return; }
                Send(res, 200, rn.EndsWith(".css") ? "text/css" : "application/javascript", txt);
                return;
            }
            if (req.HttpMethod == "GET" && path == "/api/file")
            {
                if (req.QueryString["t"] != Token) { Send(res, 403, "text/plain", "forbidden"); return; }
                string f = req.QueryString["f"] ?? "";
                if (f != SafeName(f)) { Send(res, 400, "text/plain", "bad name"); return; }
                string fp = Path.Combine(Sub("attachments"), f);
                if (!File.Exists(fp)) { Send(res, 404, "text/plain", "not found"); return; }
                res.Headers["Content-Disposition"] = "inline";
                SendBytes(res, 200, Mime(fp), File.ReadAllBytes(fp));
                return;
            }
            if (req.HttpMethod != "POST" || !path.StartsWith("/api/", StringComparison.Ordinal)) { Send(res, 404, "text/plain", "not found"); return; }
            if (req.Headers["X-Token"] != Token) { Send(res, 403, "text/plain", "forbidden"); return; }

            string body;
            using (StreamReader sr = new StreamReader(req.InputStream, Encoding.UTF8)) body = sr.ReadToEnd();
            Dictionary<string, object> a = (body.Length > 0 ? Js.DeserializeObject(body) as Dictionary<string, object> : null) ?? new Dictionary<string, object>();
            object result;
            try
            {
                if (path != "/api/ping" && path != "/api/kv" && !path.StartsWith("/api/auth/", StringComparison.Ordinal) && Cur == null)
                {
                    Send(res, 200, "application/json", Json(new { ok = false, err = "locked", locked = true }));
                    return;
                }
                switch (path)
                {
                    case "/api/auth/state": result = AuthState(); break;
                    case "/api/auth/create": result = AuthCreate(a); break;
                    case "/api/auth/login": result = AuthLogin(a); break;
                    case "/api/auth/logout": Cur = null; result = new { ok = true }; break;
                    case "/api/auth/passwd": result = AuthPasswd(a); break;
                    case "/api/auth/profile": result = AuthProfile(a); break;
                    case "/api/auth/delete": result = AuthDelete(a); break;
                    case "/api/ping": LastPing = DateTime.UtcNow; PingSeen = true; result = new { ok = true }; break;
                    case "/api/kv": result = ApiKv(a); break;
                    case "/api/load": result = ApiLoad(); break;
                    case "/api/append": result = ApiAppend(a); break;
                    case "/api/attach": result = ApiAttach(a); break;
                    case "/api/write": result = ApiWrite(a); break;
                    case "/api/backup": result = ApiBackup(true); break;
                    case "/api/pick": result = ApiPick(); break;
                    case "/api/setdir": result = ApiSetDir(a); break;
                    case "/api/clear": result = ApiClear(); break;
                    case "/api/open": result = ApiOpen(a); break;
                    default: Send(res, 404, "text/plain", "not found"); return;
                }
            }
            catch (Exception ex) { result = new { ok = false, err = ex.Message }; }
            Send(res, 200, "application/json", Json(result));
        }
        catch (Exception) { try { c.Response.Abort(); } catch (Exception) { } }
    }

    static string StrE(Dictionary<string, object> a, string k) { return Str(a, k) ?? ""; }

    static string Str(Dictionary<string, object> a, string k)
    {
        return a.ContainsKey(k) ? (a[k] as string) : null;
    }

    // ---------- users (password gate, enforced here, not only in the page) ----------
    class UserRec { public string n; public string t; public string s; public string h; }
    class UsersFile { public List<UserRec> users; }

    static void LoadUsers()
    {
        try
        {
            if (File.Exists(UsersPath))
            {
                UsersFile f = Js.Deserialize<UsersFile>(File.ReadAllText(UsersPath, Encoding.UTF8));
                if (f != null && f.users != null) Users = f.users;
            }
        }
        catch (Exception) { Users = new List<UserRec>(); }
    }

    static void SaveUsers()
    {
        UsersFile f = new UsersFile(); f.users = Users;
        string tmp = UsersPath + ".tmp";
        File.WriteAllText(tmp, Js.Serialize(f), new UTF8Encoding(false));
        if (File.Exists(UsersPath)) File.Replace(tmp, UsersPath, null); else File.Move(tmp, UsersPath);
    }

    static string HashPw(string pw, byte[] salt)
    {
        using (Rfc2898DeriveBytes k = new Rfc2898DeriveBytes(pw, salt, 100000)) return Convert.ToBase64String(k.GetBytes(32));
    }

    static bool SameStr(string a, string b)
    {
        if (a == null || b == null || a.Length != b.Length) return false;
        int d = 0; for (int i = 0; i < a.Length; i++) d |= a[i] ^ b[i];
        return d == 0;
    }

    static UserRec FindUser(string name)
    {
        foreach (UserRec u in Users) if (string.Equals(u.n, name, StringComparison.OrdinalIgnoreCase)) return u;
        return null;
    }

    static bool CheckPw(UserRec u, string pw)
    {
        if (u == null || pw == null) return false;
        return SameStr(HashPw(pw, Convert.FromBase64String(u.s)), u.h);
    }

    static object AuthState()
    {
        List<object> list = new List<object>();
        foreach (UserRec u in Users) list.Add(new { n = u.n, t = u.t });
        object cur = Cur == null ? null : new { n = Cur.n, t = Cur.t };
        return new { ok = true, setup = Users.Count == 0, users = list, user = cur };
    }

    static object AuthCreate(Dictionary<string, object> a)
    {
        if (Users.Count > 0 && Cur == null) return new { ok = false, err = "locked", locked = true };
        string name = StrE(a, "name").Trim(), team = StrE(a, "team").Trim(), pw = StrE(a, "pw");
        if (name.Length < 2 || name.Length > 40) return new { ok = false, err = "name must be 2-40 characters" };
        if (pw.Length < 8) return new { ok = false, err = "password must be at least 8 characters" };
        if (FindUser(name) != null) return new { ok = false, err = "user already exists" };
        byte[] salt = new byte[16];
        using (RandomNumberGenerator rng = RandomNumberGenerator.Create()) rng.GetBytes(salt);
        UserRec u = new UserRec(); u.n = name; u.t = team; u.s = Convert.ToBase64String(salt); u.h = HashPw(pw, salt);
        Users.Add(u); SaveUsers();
        if (Cur == null) Cur = u;
        return new { ok = true, user = new { n = u.n, t = u.t } };
    }

    static object AuthLogin(Dictionary<string, object> a)
    {
        if (DateTime.UtcNow < LockUntil) return new { ok = false, err = "too many attempts, wait " + (int)(LockUntil - DateTime.UtcNow).TotalSeconds + " seconds" };
        UserRec u = FindUser(StrE(a, "name"));
        if (!CheckPw(u, StrE(a, "pw")))
        {
            Fails++;
            Thread.Sleep(800);
            if (Fails >= 5) { LockUntil = DateTime.UtcNow.AddSeconds(60); Fails = 0; }
            return new { ok = false, err = "wrong user or password" };
        }
        Fails = 0; Cur = u;
        return new { ok = true, user = new { n = u.n, t = u.t } };
    }

    static object AuthPasswd(Dictionary<string, object> a)
    {
        if (Cur == null) return new { ok = false, err = "locked", locked = true };
        if (!CheckPw(Cur, StrE(a, "old"))) return new { ok = false, err = "current password is wrong" };
        string np = StrE(a, "new");
        if (np.Length < 8) return new { ok = false, err = "password must be at least 8 characters" };
        byte[] salt = new byte[16];
        using (RandomNumberGenerator rng = RandomNumberGenerator.Create()) rng.GetBytes(salt);
        Cur.s = Convert.ToBase64String(salt); Cur.h = HashPw(np, salt); SaveUsers();
        return new { ok = true };
    }

    static object AuthProfile(Dictionary<string, object> a)
    {
        if (Cur == null) return new { ok = false, err = "locked", locked = true };
        Cur.t = StrE(a, "team").Trim(); SaveUsers();
        return new { ok = true, user = new { n = Cur.n, t = Cur.t } };
    }

    static object AuthDelete(Dictionary<string, object> a)
    {
        if (Cur == null) return new { ok = false, err = "locked", locked = true };
        if (!CheckPw(Cur, StrE(a, "pw"))) return new { ok = false, err = "your password is wrong" };
        UserRec u = FindUser(StrE(a, "name"));
        if (u == null) return new { ok = false, err = "no such user" };
        if (object.ReferenceEquals(u, Cur)) return new { ok = false, err = "you cannot delete yourself" };
        Users.Remove(u); SaveUsers();
        return new { ok = true };
    }

    static object ApiKv(Dictionary<string, object> a)
    {
        string k = Str(a, "k");
        if (string.IsNullOrEmpty(k) || k.StartsWith("_", StringComparison.Ordinal)) return new { ok = false, err = "bad key" };
        string v = Str(a, "v");
        lock (Gate) { if (v == null) Kv.Remove(k); else Kv[k] = v; SaveKvLocked(); }
        return new { ok = true };
    }

    static string SafeName(string n)
    {
        if (n == null) n = "";
        foreach (char ch in Path.GetInvalidFileNameChars()) n = n.Replace(ch, '_');
        n = n.Trim().TrimEnd('.');
        if (n.Length > 150)
        {
            string ext = Path.GetExtension(n);
            n = n.Substring(0, 150 - ext.Length) + ext;
        }
        return n.Length == 0 ? "file" : n;
    }

    static string UniquePath(string dir, string name, out bool renamed)
    {
        renamed = false;
        string p = Path.Combine(dir, name);
        if (!File.Exists(p)) return p;
        string b = Path.GetFileNameWithoutExtension(name), e = Path.GetExtension(name);
        for (int i = 2; i < 1000; i++)
        {
            p = Path.Combine(dir, b + " (" + i + ")" + e);
            if (!File.Exists(p)) { renamed = true; return p; }
        }
        throw new IOException("too many files with the same name");
    }

    // ---------- event log ----------
    static string LogPath() { return Path.Combine(DataDir(), "events.jsonl"); }

    static object ApiLoad()
    {
        string p = LogPath();
        string text = "";
        lock (LogGate)
        {
            ApiBackup(false);
            if (File.Exists(p)) text = File.ReadAllText(p, Encoding.UTF8);
        }
        return new { ok = true, text = text, dir = DataDir() };
    }

    static object ApiAppend(Dictionary<string, object> a)
    {
        IEnumerable lines = a.ContainsKey("lines") ? a["lines"] as IEnumerable : null;
        if (lines == null) return new { ok = false, err = "no lines" };
        StringBuilder sb = new StringBuilder();
        foreach (object o in lines)
        {
            string l = o as string;
            if (string.IsNullOrEmpty(l)) continue;
            sb.Append(l.Replace("\r", " ").Replace("\n", " ")).Append('\n');
        }
        if (sb.Length == 0) return new { ok = true };
        byte[] bytes = new UTF8Encoding(false).GetBytes(sb.ToString());
        lock (LogGate)
        {
            using (FileStream fs = new FileStream(LogPath(), FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.Read))
            {
                if (fs.Length > 0)
                {
                    fs.Seek(-1, SeekOrigin.End);
                    if (fs.ReadByte() != '\n') fs.WriteByte((byte)'\n');   // repair a half-written last line
                }
                fs.Seek(0, SeekOrigin.End);
                fs.Write(bytes, 0, bytes.Length);
                fs.Flush(true);
            }
        }
        return new { ok = true };
    }

    // daily automatic backup of the log (once per day, keeps 30); force = also manual copy with a time stamp
    static object ApiBackup(bool force)
    {
        string p = LogPath();
        if (!File.Exists(p)) return new { ok = true, name = (string)null };
        string dir = Sub("backups");
        string name = "events-" + DateTime.Now.ToString("yyyyMMdd") + (force ? "-" + DateTime.Now.ToString("HHmmss") : "") + ".jsonl";
        string target = Path.Combine(dir, name);
        if (!File.Exists(target)) File.Copy(p, target);
        string[] all = Directory.GetFiles(dir, "events-*.jsonl");
        Array.Sort(all);
        for (int i = 0; i < all.Length - 30; i++) { try { File.Delete(all[i]); } catch (Exception) { } }
        return new { ok = true, name = name };
    }

    // ---------- files ----------
    static object ApiAttach(Dictionary<string, object> a)
    {
        string data = Str(a, "data");
        if (string.IsNullOrEmpty(data)) return new { ok = false, err = "no data" };
        int comma = data.IndexOf(',');
        if (comma < 0) return new { ok = false, err = "bad data" };
        byte[] bytes = Convert.FromBase64String(data.Substring(comma + 1));
        string stored = DateTime.Now.ToString("yyyyMMddHHmmss") + "-" + Guid.NewGuid().ToString("N").Substring(0, 4) + "-" + SafeName(Str(a, "name"));
        File.WriteAllBytes(Path.Combine(Sub("attachments"), stored), bytes);
        return new { ok = true, stored = stored };
    }

    static object ApiWrite(Dictionary<string, object> a)
    {
        string sub = Str(a, "sub");
        if (sub != "notes" && sub != "exports") return new { ok = false, err = "bad folder" };
        string dir = Sub(sub);
        string text = Str(a, "text") ?? "";
        bool bom = a.ContainsKey("bom") && a["bom"] is bool && (bool)a["bom"];
        bool ren;
        string target = UniquePath(dir, SafeName(Str(a, "name")), out ren);
        File.WriteAllText(target, text, new UTF8Encoding(bom));
        return new { ok = true, dir = dir, name = Path.GetFileName(target) };
    }

    static object ApiPick()
    {
        string start = DataDir();
        string chosen = null;
        string err = null;
        Thread t = new Thread(delegate()
        {
            try
            {
                using (Form owner = new Form())
                {
                    owner.TopMost = true;
                    owner.ShowInTaskbar = false;
                    owner.Opacity = 0;
                    owner.StartPosition = FormStartPosition.CenterScreen;
                    owner.Width = 1; owner.Height = 1;
                    owner.Show();
                    using (FolderBrowserDialog d = new FolderBrowserDialog())
                    {
                        d.Description = "Choose the DeskLite data folder (tickets, knowledge base, CMDB)";
                        d.ShowNewFolderButton = true;
                        if (Directory.Exists(start)) d.SelectedPath = start;
                        if (d.ShowDialog(owner) == DialogResult.OK) chosen = d.SelectedPath;
                    }
                }
            }
            catch (Exception ex) { err = ex.Message; }
        });
        t.SetApartmentState(ApartmentState.STA);
        t.Start();
        t.Join();
        if (err != null) return new { ok = false, err = err };
        if (string.IsNullOrEmpty(chosen)) return new { ok = true, dir = (string)null };
        Directory.CreateDirectory(chosen);
        lock (Gate) { Kv["_dir"] = chosen; SaveKvLocked(); }
        return new { ok = true, dir = chosen };
    }

    static object ApiSetDir(Dictionary<string, object> a)
    {
        string d = Str(a, "dir").Trim().Trim((char)34);
        if (d.Length < 3) return new { ok = false, err = "empty path" };
        try
        {
            d = Path.GetFullPath(d);
            Directory.CreateDirectory(d);
            string probe = Path.Combine(d, ".write-test");
            File.WriteAllText(probe, "x");
            File.Delete(probe);
        }
        catch (Exception ex) { return new { ok = false, err = ex.Message }; }
        lock (Gate) { Kv["_dir"] = d; SaveKvLocked(); }
        return new { ok = true, dir = d };
    }

    static object ApiClear()
    {
        lock (Gate) { Kv.Remove("_dir"); SaveKvLocked(); }
        return new { ok = true, dir = DefaultDir() };
    }

    static object ApiOpen(Dictionary<string, object> a)
    {
        string sub = Str(a, "sub");
        string d = (sub == "notes" || sub == "exports" || sub == "attachments" || sub == "backups") ? Sub(sub) : DataDir();
        Process.Start("explorer.exe", "\"" + d + "\"");
        return new { ok = true };
    }
}

#if WV2
static class NativeWindow
{
    [MethodImpl(MethodImplOptions.NoInlining)]
    public static bool Run(string url, string userData, EventWaitHandle showEvent)
    {
        bool failed = false;
        Form f = new Form();
        f.Text = "DeskLite";
        f.StartPosition = FormStartPosition.CenterScreen;
        f.Size = new Size(1360, 900);
        try { f.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch (Exception) { }
        WebView2 wv = new WebView2();
        wv.Dock = DockStyle.Fill;
        CoreWebView2CreationProperties cp = new CoreWebView2CreationProperties();
        cp.UserDataFolder = userData;
        wv.CreationProperties = cp;
        f.Controls.Add(wv);

        wv.CoreWebView2InitializationCompleted += delegate(object s, CoreWebView2InitializationCompletedEventArgs e)
        {
            if (!e.IsSuccess) { failed = true; f.Close(); return; }
            wv.CoreWebView2.NewWindowRequested += delegate(object s2, CoreWebView2NewWindowRequestedEventArgs a)
            {
                a.Handled = true;
                try { if (a.Uri.StartsWith("http", StringComparison.OrdinalIgnoreCase)) Process.Start(a.Uri); } catch (Exception) { }
            };
            wv.CoreWebView2.Navigate(url);
        };
        f.Shown += delegate
        {
            try
            {
                Task t = wv.EnsureCoreWebView2Async(null);
                t.ContinueWith(delegate(Task x)
                {
                    if (x.IsFaulted) { try { f.BeginInvoke(new MethodInvoker(delegate { failed = true; f.Close(); })); } catch (Exception) { } }
                });
            }
            catch (Exception) { failed = true; f.Close(); }
        };

        Thread w = new Thread(delegate()
        {
            while (true)
            {
                try { showEvent.WaitOne(); f.BeginInvoke(new MethodInvoker(delegate
                {
                    if (f.WindowState == FormWindowState.Minimized) f.WindowState = FormWindowState.Normal;
                    f.Activate();
                })); }
                catch (Exception) { return; }
            }
        });
        w.IsBackground = true;
        w.Start();

        Application.Run(f);
        return !failed;
    }
}
#endif
