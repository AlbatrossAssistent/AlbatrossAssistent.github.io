// Moonbase's sign-in screen service: lets Remote desktop show the Windows sign-in or lock screen and use the mouse and keyboard there.
// Normal programs can't: Windows keeps that screen on a desktop of its own. This is the only part of Moonbase that runs as SYSTEM,
// so it does as little as possible, and it is off until someone switches it on in the app's tray menu and approves it as administrator.
//
//   --install <user SID>   (as administrator) copies itself to Program Files, where programs without admin rights can't change it,
//                          and makes the service, for that one Windows user's Moonbase
//   --uninstall            (as administrator) removes it again
//   --service <user SID>   the service: answers on the pipe \\.\pipe\MoonbaseSignin, which only that user and SYSTEM can open, only
//                          from this PC; one line in, one line out
//   --worker               started by the service in the screen's session while it is needed: takes the pictures, presses the keys
//
// What keeps it narrow:
// - Every picture and every input is refused unless nobody is signed in on the PC's screen or that session is locked. This matters
//   most for User Account Control: its "do you want to allow this app" prompt is on the same protected desktop, and a program that
//   could click there through this service would have admin rights. So also never while such a prompt (consent.exe) is open.
// - It knows a fixed list of commands with numbers in them. It runs no programs, opens no files and stores and logs no input.
// Built by build-signin.ps1. With TEST defined (test/signin-screen.js only, never shipped) it says "locked" and only counts inputs.
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.IO.Pipes;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using System.ServiceProcess;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using Microsoft.Win32;
using Microsoft.Win32.SafeHandles;

[assembly: AssemblyTitle("Moonbase sign-in screen")]
[assembly: AssemblyProduct("Moonbase")]
[assembly: AssemblyVersion("1.0.0.0")]

static class Program {
    public const string Name = "MoonbaseSignin", PipeName = "MoonbaseSignin";
    public const int Protocol = 1;
    public static readonly Regex Sid = new Regex(@"^S-1-[0-9]+(-[0-9]+){1,14}$");

    [MTAThread]
    static int Main(string[] a) {
        string cmd = a.Length > 0 ? a[0] : "", arg = a.Length > 1 ? a[1] : "";
        try {
            if (cmd == "--worker") { Worker.Run(); return 0; }
            if (cmd == "--service" && Sid.IsMatch(arg)) { ServiceBase.Run(new Service(arg)); return 0; }
            if (cmd == "--install" && Sid.IsMatch(arg)) { Setup.Install(arg); return 0; }
            if (cmd == "--uninstall") { Setup.Uninstall(); return 0; }
#if TEST
            if (cmd == "--mode") { using (var o = new StreamWriter(Console.OpenStandardOutput())) o.Write(Session.RealMode((uint)Process.GetCurrentProcess().SessionId) + " " + Session.Seen); return 0; }
            if (cmd == "--test") { new PipeServer(arg, a[2]).Loop(); return 0; }
#endif
        } catch (Exception e) {
#if TEST
            using (var o = new StreamWriter(Console.OpenStandardError())) o.Write(e);
#endif
            if (cmd == "--install" || cmd == "--uninstall") { try { EventLog.WriteEntry("Application", "Moonbase sign-in screen: " + e.Message, EventLogEntryType.Error); } catch {} }
            return 1;
        }
        return 2;
    }
}

// ---------- which screen is showing ----------
static class Session {
    [DllImport("kernel32.dll")] static extern uint WTSGetActiveConsoleSessionId();
    [DllImport("wtsapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool WTSQuerySessionInformationW(IntPtr server, uint session, int info, out IntPtr buffer, out int bytes);
    [DllImport("wtsapi32.dll")] static extern void WTSFreeMemory(IntPtr p);
    public const uint None = 0xFFFFFFFF;
#if TEST
    public static string Seen = "";
#endif
    public static uint Console() { return WTSGetActiveConsoleSessionId(); }

    // "signin": nobody is signed in on the PC's screen. "locked": someone is, and it is locked. "open": someone is using it.
    // "busy": an admin prompt is open. "none": no screen right now. Anything unclear counts as "open", where nothing is allowed.
    public static string RealMode(uint id) {
        if (id == None) return "none";
        IntPtr p; int n;
        if (!WTSQuerySessionInformationW(IntPtr.Zero, id, 25, out p, out n)) return "open";          // WTSSessionInfoEx
        try {
            // WTSINFOEXW: Level, then (8-aligned) SessionId, SessionState, SessionFlags, WinStationName[33], UserName[21]
            if (n < 8 + 12 + 33 * 2 + 21 * 2 || Marshal.ReadInt32(p, 0) != 1) return "open";
            int flags = Marshal.ReadInt32(p, 16);
            string user = Marshal.PtrToStringUni(new IntPtr(p.ToInt64() + 20 + 33 * 2), 21).Split('\0')[0];
#if TEST
            Seen = user + " " + flags;
#endif
            string mode = user == "" ? "signin" : flags == 0 ? "locked" : "open";
            if (mode != "open") foreach (var c in Process.GetProcessesByName("consent")) using (c) { try { if (c.SessionId == (int)id) mode = "busy"; } catch { mode = "busy"; } }
            return mode;
        } finally { WTSFreeMemory(p); }
    }
    public static string Mode(uint id) {
#if TEST
        string f = Environment.GetEnvironmentVariable("SIGNIN_TEST_MODE"); return f != null && File.Exists(f) ? File.ReadAllText(f).Trim() : "locked";
#else
        return RealMode(id);
#endif
    }
    public static bool Allowed(string mode) { return mode == "signin" || mode == "locked"; }
}

// ---------- the service ----------
class Service : ServiceBase {
    readonly string sid; PipeServer server;
    public Service(string sid) { this.sid = sid; ServiceName = Program.Name; CanStop = true; AutoLog = false; }
    protected override void OnStart(string[] args) {
        server = new PipeServer(sid, Program.PipeName);
        new Thread(server.Loop) { IsBackground = true }.Start();
    }
    protected override void OnStop() { if (server != null) server.EndWorker(); }
}

class PipeServer {
    [StructLayout(LayoutKind.Sequential)] struct SECURITY_ATTRIBUTES { public int nLength; public IntPtr lpSecurityDescriptor; public int bInheritHandle; }
    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern SafePipeHandle CreateNamedPipeW(string name, uint open, uint mode, uint max, uint outBuf, uint inBuf, uint timeout, ref SECURITY_ATTRIBUTES sa);
    [DllImport("sas.dll")] static extern void SendSAS(bool asUser);

    readonly string sid, name; WorkerLink worker; readonly object gate = new object(); readonly Timer idle;
    public PipeServer(string sid, string name) { this.sid = sid; this.name = name; idle = new Timer(delegate { lock (gate) EndWorkerLocked(); }); }

    public void Loop() {
        // One instance, the first one (nobody can have made a pipe with this name before, or add one later), no other computers.
        var sd = new RawSecurityDescriptor("D:P(A;;GA;;;SY)(A;;GRGW;;;" + sid + ")");
        var raw = new byte[sd.BinaryLength]; sd.GetBinaryForm(raw, 0);
        var pin = GCHandle.Alloc(raw, GCHandleType.Pinned);
        SafePipeHandle h;
        try {
            var sa = new SECURITY_ATTRIBUTES { nLength = Marshal.SizeOf(typeof(SECURITY_ATTRIBUTES)), lpSecurityDescriptor = pin.AddrOfPinnedObject() };
            h = CreateNamedPipeW(@"\\.\pipe\" + name, 0x3 | 0x00080000, 0x8, 1, 1 << 20, 4096, 0, ref sa);
            if (h.IsInvalid) { Environment.Exit(3); return; }
        } finally { pin.Free(); }
        var pipe = new NamedPipeServerStream(PipeDirection.InOut, false, false, h);
        for (;;) {
            try {
                pipe.WaitForConnection();
                string line;
                while ((line = Line.Read(pipe, 12000)) != null) Line.Write(pipe, Answer(line));
            } catch (IOException) {} catch (InvalidDataException) {}
            EndWorker();
            try { pipe.Disconnect(); } catch { Thread.Sleep(200); }
        }
    }

    string Answer(string line) {
        var a = line.Split(' ');
        uint session = Session.Console(); string mode = Session.Mode(session);
        if (a[0] == "state") return "ok " + Program.Protocol + " " + mode;
        if (!Session.Allowed(mode)) { EndWorker(); return "no " + mode; }
        if (a[0] == "sas") { CtrlAltDel(); return "ok"; }
        if (!Worker.Knows(a)) return "no command";
        lock (gate) {
            idle.Change(30000, Timeout.Infinite);
            if (worker != null && (worker.Session != session || !worker.Alive)) EndWorkerLocked();
            try {
                if (worker == null) worker = new WorkerLink(session);
                return worker.Ask(line);
            } catch (Exception e) { EndWorkerLocked(); return "no worker " + e.GetType().Name; }
        }
    }
    public void EndWorker() { lock (gate) EndWorkerLocked(); }
    void EndWorkerLocked() { if (worker != null) { worker.Dispose(); worker = null; } }

    // Windows only takes Ctrl+Alt+Del from a service while a policy allows it: allowed for this moment, then as it was before
    static void CtrlAltDel() {
#if !TEST
        using (var k = Registry.LocalMachine.CreateSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System")) {
            object before = k.GetValue("SoftwareSASGeneration");
            bool allowed = before is int && ((int)before & 1) == 1;
            try { if (!allowed) k.SetValue("SoftwareSASGeneration", 1, RegistryValueKind.DWord); SendSAS(false); if (!allowed) Thread.Sleep(300); }
            finally { if (!allowed) { if (before == null) k.DeleteValue("SoftwareSASGeneration", false); else k.SetValue("SoftwareSASGeneration", before); } }
        }
#endif
    }
}

static class Line {
    public static string Read(Stream s, int max) {
        var b = new List<byte>(256);
        for (;;) {
            int c = s.ReadByte();
            if (c < 0) return null;
            if (c == '\n') return Encoding.ASCII.GetString(b.ToArray());
            if (b.Count >= max) throw new InvalidDataException();
            b.Add((byte)c);
        }
    }
    public static void Write(Stream s, string t) { var b = Encoding.ASCII.GetBytes(t + "\n"); s.Write(b, 0, b.Length); s.Flush(); }
}

// the helper in the screen's session: the service itself is in Windows' background session, which has no screen
class WorkerLink : IDisposable {
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct STARTUPINFO { public int cb; public string r1, desktop, title; public int x, y, w, h, cx, cy, fill, flags; public short show, r2; public IntPtr r3, stdin, stdout, stderr; }
    [StructLayout(LayoutKind.Sequential)] struct PROCESS_INFORMATION { public IntPtr process, thread; public int pid, tid; }
    [DllImport("advapi32.dll", SetLastError = true)] static extern bool OpenProcessToken(IntPtr process, uint access, out IntPtr token);
    [DllImport("advapi32.dll", SetLastError = true)] static extern bool DuplicateTokenEx(IntPtr token, uint access, IntPtr sa, int level, int type, out IntPtr copy);
    [DllImport("advapi32.dll", SetLastError = true)] static extern bool SetTokenInformation(IntPtr token, int cls, ref uint value, int size);
    [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern bool CreateProcessAsUserW(IntPtr token, string app, StringBuilder cmd, IntPtr psa, IntPtr tsa, bool inherit, uint flags, IntPtr env, string dir, ref STARTUPINFO si, out PROCESS_INFORMATION pi);
    [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);

    public readonly uint Session;
    readonly AnonymousPipeServerStream to, from; readonly Process process;
    public bool Alive { get { try { return !process.HasExited; } catch { return false; } } }

    public WorkerLink(uint session) {
        Session = session;
        string exe = Assembly.GetExecutingAssembly().Location;
        to = new AnonymousPipeServerStream(PipeDirection.Out, HandleInheritability.Inheritable);
        from = new AnonymousPipeServerStream(PipeDirection.In, HandleInheritability.Inheritable);
        IntPtr own = IntPtr.Zero, token = IntPtr.Zero;
        try {
            if (!OpenProcessToken(GetCurrentProcess(), 0xF01FF, out own)) throw new Win32Exception();
            if (!DuplicateTokenEx(own, 0xF01FF, IntPtr.Zero, 2, 1, out token)) throw new Win32Exception();
#if !TEST
            uint id = session;
            if (!SetTokenInformation(token, 12, ref id, 4)) throw new Win32Exception();      // TokenSessionId
#endif
            var si = new STARTUPINFO { flags = 0x100, stdin = to.ClientSafePipeHandle.DangerousGetHandle(), stdout = from.ClientSafePipeHandle.DangerousGetHandle() };
            si.cb = Marshal.SizeOf(typeof(STARTUPINFO));
#if !TEST
            si.desktop = @"winsta0\Winlogon";
#endif
            PROCESS_INFORMATION pi;
            if (!CreateProcessAsUserW(token, exe, new StringBuilder("\"" + exe + "\" --worker"), IntPtr.Zero, IntPtr.Zero, true, 0x08000000, IntPtr.Zero, Path.GetDirectoryName(exe), ref si, out pi)) throw new Win32Exception();
            CloseHandle(pi.thread);
            try { process = Process.GetProcessById(pi.pid); } finally { CloseHandle(pi.process); }
        } catch { to.Dispose(); from.Dispose(); throw; }
        finally {
            if (token != IntPtr.Zero) CloseHandle(token);
            if (own != IntPtr.Zero) CloseHandle(own);
            to.DisposeLocalCopyOfClientHandle(); from.DisposeLocalCopyOfClientHandle();
        }
    }
    public string Ask(string line) {
        // a helper that hangs is ended, which ends the read below
        using (new Timer(delegate { try { process.Kill(); } catch {} }, null, 8000, Timeout.Infinite)) {
            Line.Write(to, line);
            string r = Line.Read(from, 12 << 20);
            if (r == null) throw new EndOfStreamException();
            return r;
        }
    }
    public void Dispose() {
        try { to.Dispose(); } catch {}                                     // its input ends: it goes by itself
        try { if (!process.WaitForExit(1000)) process.Kill(); } catch {}
        try { from.Dispose(); } catch {}
        process.Dispose();
    }
}

// ---------- the helper: pictures of the screen that has the input, and the mouse and keyboard there ----------
static class Worker {
    [StructLayout(LayoutKind.Sequential)] struct POINT { public int X, Y; }
    [StructLayout(LayoutKind.Sequential)] struct CURSORINFO { public int cbSize, flags; public IntPtr hCursor; public POINT pt; }
    [StructLayout(LayoutKind.Sequential)] struct ICONINFO { public bool fIcon; public int xHot, yHot; public IntPtr hbmMask, hbmColor; }
    [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx, dy; public uint data, flags, time; public IntPtr extra; }
    [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort vk, scan; public uint flags, time; public IntPtr extra; }
    [StructLayout(LayoutKind.Explicit)] struct U { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
    [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public U u; }
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr c);
    [DllImport("user32.dll", SetLastError = true)] static extern IntPtr OpenInputDesktop(uint flags, bool inherit, uint access);
    [DllImport("user32.dll", SetLastError = true)] static extern bool SetThreadDesktop(IntPtr d);
    [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr d);
    [DllImport("user32.dll")] static extern int GetSystemMetrics(int i);
    [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr w);
    [DllImport("user32.dll")] static extern int ReleaseDC(IntPtr w, IntPtr dc);
    [DllImport("user32.dll")] static extern bool GetCursorInfo(ref CURSORINFO ci);
    [DllImport("user32.dll")] static extern bool GetIconInfo(IntPtr icon, out ICONINFO info);
    [DllImport("user32.dll")] static extern bool DrawIconEx(IntPtr dc, int x, int y, IntPtr icon, int w, int h, int step, IntPtr brush, int flags);
    [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] i, int size);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr w, IntPtr pid);
    [DllImport("user32.dll")] static extern IntPtr GetKeyboardLayout(uint thread);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern short VkKeyScanExW(char c, IntPtr layout);
    [DllImport("user32.dll")] static extern uint MapVirtualKeyW(uint code, uint type);
    [DllImport("gdi32.dll", SetLastError = true)] static extern bool StretchBlt(IntPtr d, int dx, int dy, int dw, int dh, IntPtr s, int sx, int sy, int sw, int sh, int rop);
    [DllImport("gdi32.dll")] static extern int SetStretchBltMode(IntPtr dc, int mode);
    [DllImport("gdi32.dll")] static extern bool SetBrushOrgEx(IntPtr dc, int x, int y, IntPtr old);
    [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr o);
    [DllImport("kernel32.dll")] static extern uint SetThreadExecutionState(uint f);

    // command → how many whole numbers follow it ("shot" also has the last picture's id, "text" its base64)
    static readonly Dictionary<string, int> Numbers = new Dictionary<string, int> { { "shot", 2 }, { "move", 2 }, { "button", 2 }, { "wheel", 2 }, { "vk", 2 }, { "sc", 2 }, { "text", 0 } };
    static readonly Regex Number = new Regex(@"^-?[0-9]{1,6}$"), Extra = new Regex(@"^[A-Za-z0-9+/=-]{1,11000}$");
    public static bool Knows(string[] a) {
        int n; if (!Numbers.TryGetValue(a[0], out n)) return false;
        bool extra = a[0] == "shot" || a[0] == "text";
        if (a.Length != 1 + n + (extra ? 1 : 0)) return false;
        for (int i = 1; i <= n; i++) if (!Number.IsMatch(a[i])) return false;
        return !extra || Extra.IsMatch(a[a.Length - 1]);
    }

    static IntPtr desktop = IntPtr.Zero;
    // the sign-in screen, the lock screen and the password box can be on different desktops: follow the one that has the input
    static void Follow() {
        IntPtr d = OpenInputDesktop(0, false, 0x10000000);
        if (d == IntPtr.Zero) throw new Win32Exception();
        if (!SetThreadDesktop(d)) { var e = new Win32Exception(); CloseDesktop(d); throw e; }
        if (desktop != IntPtr.Zero) CloseDesktop(desktop);
        desktop = d;
    }

    public static void Run() {
        SetProcessDpiAwarenessContext(new IntPtr(-4));
        using (var i = Console.OpenStandardInput()) using (var o = Console.OpenStandardOutput()) {
            string line; bool first = true;
            while ((line = Line.Read(i, 12000)) != null) {
                string r;
                try {
                    var a = line.Split(' ');
                    if (!Knows(a)) r = "no command";
                    else {
                        Follow();
                        if (first) { first = false; Send(Mouse(0x1, 0, 0, 0)); }           // a dark monitor wakes up
                        r = Do(a);
                    }
                } catch (Exception e) { r = "no " + e.GetType().Name; }
                Line.Write(o, r);
            }
        }
    }
    static string Do(string[] a) {
        if (a[0] == "shot") return Shot(int.Parse(a[1]), int.Parse(a[2]), a[3]);
        if (a[0] == "text") { Text(Encoding.UTF8.GetString(Convert.FromBase64String(a[1]))); return "ok"; }
        int x = int.Parse(a[1]), y = int.Parse(a[2]);
        if (a[0] == "move") Send(Mouse(0x8001, Math.Max(0, Math.Min(65535, x)), Math.Max(0, Math.Min(65535, y)), 0));
        if (a[0] == "button") Send(Mouse(x == 1 ? (y == 1 ? 8u : 16u) : x == 2 ? (y == 1 ? 32u : 64u) : (y == 1 ? 2u : 4u), 0, 0, 0));
        if (a[0] == "wheel") Send(Mouse(y == 1 ? 0x1000u : 0x800u, 0, 0, x));
        if (a[0] == "vk" && x > 0 && x < 255) Send(Vk((ushort)x, y == 1));
        if (a[0] == "sc" && x > 0 && x < 128) Send(Key(0, (ushort)x, y == 1 ? 8u : 10u));
        return "ok";
    }
    static INPUT Mouse(uint flags, int dx, int dy, int data) { var i = new INPUT(); i.u.mi.flags = flags; i.u.mi.dx = dx; i.u.mi.dy = dy; i.u.mi.data = unchecked((uint)data); return i; }
    static INPUT Key(ushort vk, ushort scan, uint flags) { var i = new INPUT(); i.type = 1; i.u.ki.vk = vk; i.u.ki.scan = scan; i.u.ki.flags = flags; return i; }
    static INPUT Vk(ushort vk, bool down) {
        bool ext = (vk >= 0x21 && vk <= 0x28) || vk == 0x2D || vk == 0x2E || vk == 0x5B || vk == 0x5C || vk == 0x5D || vk == 0xA3 || vk == 0xA5 || vk == 0x6F || vk == 0x90;
        return Key(vk, (ushort)MapVirtualKeyW(vk, 0), (down ? 0u : 2u) | (ext ? 1u : 0u));
    }
    static void Send(params INPUT[] a) {
#if !TEST
        if (a.Length > 0 && SendInput((uint)a.Length, a, Marshal.SizeOf(typeof(INPUT))) != a.Length) throw new Win32Exception();
#endif
    }
    // letters as the keys of the screen's own keyboard layout; a character that isn't on it as itself
    static void Text(string t) {
        IntPtr layout = GetKeyboardLayout(GetWindowThreadProcessId(GetForegroundWindow(), IntPtr.Zero));
        var list = new List<INPUT>();
        foreach (char c in t.Length > 2000 ? t.Substring(0, 2000) : t) {
            if (c == '\n') { list.Add(Vk(13, true)); list.Add(Vk(13, false)); continue; }
            if (c < ' ') continue;
            short k = VkKeyScanExW(c, layout); int mods = k >> 8 & 0xFF;
            if (k == -1 || mods > 7) { list.Add(Key(0, c, 4)); list.Add(Key(0, c, 6)); continue; }
            var held = new List<ushort>();
            if ((mods & 1) != 0) held.Add(0x10); if ((mods & 2) != 0) held.Add(0x11); if ((mods & 4) != 0) held.Add(0x12);
            foreach (var m in held) list.Add(Vk(m, true));
            list.Add(Vk((ushort)(k & 0xFF), true)); list.Add(Vk((ushort)(k & 0xFF), false));
            held.Reverse(); foreach (var m in held) list.Add(Vk(m, false));
        }
        Send(list.ToArray());
    }

    static Bitmap pic; static ImageCodecInfo jpeg;
    // the main monitor (Windows signs in there), shrunk to at most max pixels wide: "ok w h id jpeg", or "same" for an unchanged one
    static string Shot(int max, int quality, string since) {
        SetThreadExecutionState(2);                                        // the monitor stays on while someone watches
        max = Math.Max(480, Math.Min(2560, max)); quality = Math.Max(25, Math.Min(90, quality));
        int w = GetSystemMetrics(0), h = GetSystemMetrics(1); if (w < 1 || h < 1) return "no screen";
        double k = Math.Min(1.0, (double)max / w); int tw = Math.Max(1, (int)(w * k)), th = Math.Max(1, (int)(h * k));
        if (pic == null || pic.Width != tw || pic.Height != th) { if (pic != null) pic.Dispose(); pic = new Bitmap(tw, th, PixelFormat.Format24bppRgb); }
        IntPtr screen = GetDC(IntPtr.Zero); bool copied;
        try {
            using (var g = Graphics.FromImage(pic)) {
                IntPtr dc = g.GetHdc();
                try {
                    SetStretchBltMode(dc, 4); SetBrushOrgEx(dc, 0, 0, IntPtr.Zero);
                    copied = StretchBlt(dc, 0, 0, tw, th, screen, 0, 0, w, h, 0x40CC0020);
                    var ci = new CURSORINFO(); ci.cbSize = Marshal.SizeOf(typeof(CURSORINFO)); ICONINFO ii;
                    if (copied && GetCursorInfo(ref ci) && ci.flags == 1 && GetIconInfo(ci.hCursor, out ii)) {
                        if (ii.hbmMask != IntPtr.Zero) DeleteObject(ii.hbmMask); if (ii.hbmColor != IntPtr.Zero) DeleteObject(ii.hbmColor);
                        DrawIconEx(dc, (int)(ci.pt.X * k) - ii.xHot, (int)(ci.pt.Y * k) - ii.yHot, ci.hCursor, 0, 0, 0, IntPtr.Zero, 3);
                    }
                } finally { g.ReleaseHdc(dc); }
            }
        } finally { ReleaseDC(IntPtr.Zero, screen); }
        if (!copied) return "no picture";
        var bd = pic.LockBits(new Rectangle(0, 0, tw, th), ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
        long sum = quality;
        try { int n = bd.Stride * th / 8; for (int i = 0; i < n; i++) sum = unchecked(sum * 31 + Marshal.ReadInt64(bd.Scan0, i * 8)); } finally { pic.UnlockBits(bd); }
        string id = sum.ToString("x16");
        if (id == since) return "same";
        if (jpeg == null) foreach (var c in ImageCodecInfo.GetImageEncoders()) if (c.MimeType == "image/jpeg") jpeg = c;
        using (var ep = new EncoderParameters(1)) using (var ms = new MemoryStream()) {
            ep.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, (long)quality);
            pic.Save(ms, jpeg, ep);
            return "ok " + tw + " " + th + " " + id + " " + Convert.ToBase64String(ms.GetBuffer(), 0, (int)ms.Length);
        }
    }
}

// ---------- switching it on and off (as administrator) ----------
static class Setup {
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool MoveFileExW(string from, string to, int flags);
    static string Dir { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Moonbase", "SigninScreen"); } }
    static string Exe { get { return Path.Combine(Dir, "MoonbaseSignin.exe"); } }
    static int Sc(string args) {
        using (var p = Process.Start(new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "sc.exe"), args) { UseShellExecute = false, CreateNoWindow = true })) { p.WaitForExit(); return p.ExitCode; }
    }
    static void Stop() {
        try {
            using (var s = new ServiceController(Program.Name)) {
                if (s.Status != ServiceControllerStatus.Stopped) { s.Stop(); s.WaitForStatus(ServiceControllerStatus.Stopped, TimeSpan.FromSeconds(15)); }
            }
        } catch (InvalidOperationException) {}                              // not there
        Thread.Sleep(500);
    }
    public static void Install(string sid) {
        new SecurityIdentifier(sid);
        Stop(); Sc("delete " + Program.Name);
        Directory.CreateDirectory(Dir);
        File.Copy(Assembly.GetExecutingAssembly().Location, Exe, true);
        int r = 1;
        for (int i = 0; i < 10 && r != 0; i++) {                            // a service that was just deleted needs a moment
            r = Sc("create " + Program.Name + " binPath= \"\\\"" + Exe + "\\\" --service " + sid + "\" start= auto DisplayName= \"Moonbase sign-in screen\"");
            if (r != 0) Thread.Sleep(500);
        }
        if (r != 0) throw new Win32Exception(r);
        Sc("description " + Program.Name + " \"Shows the Windows sign-in and lock screen in Moonbase's Remote desktop. Switch it off in Moonbase's tray menu.\"");
        Sc("failure " + Program.Name + " reset= 86400 actions= restart/5000/restart/30000/restart/60000");
        using (var s = new ServiceController(Program.Name)) { s.Start(); s.WaitForStatus(ServiceControllerStatus.Running, TimeSpan.FromSeconds(20)); }
    }
    public static void Uninstall() {
        Stop();
        int r = Sc("delete " + Program.Name);
        if (r != 0 && r != 1060) throw new Win32Exception(r);               // 1060: it isn't there
        foreach (var p in new[] { Exe, Dir }) {
            try { if (p == Exe) File.Delete(p); else Directory.Delete(p); }
            catch (DirectoryNotFoundException) {}
            catch { MoveFileExW(p, null, 4); }                               // this very file, run from there: gone at the next restart
        }
        try { Directory.Delete(Path.GetDirectoryName(Dir)); } catch {}      // only when empty
    }
}
