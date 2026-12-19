# Remote desktop: the PC's screen as pictures, and the mouse and keyboard from another device. Run by the desktop helper
# (desktop.js) in the signed-in Windows session, in its own PowerShell, so a stream of pictures never holds up the Hub's
# commands. One request per line on stdin (JSON), one answer per line on stdout: "@@<id> <json>".
#   screens                                   the displays, in physical pixels
#   shot  { x, y, w, h, max, q }              that part of the desktop (with the mouse pointer drawn in), shrunk to at most
#                                             max pixels wide, as JPEG quality q: { w, h, img }
#   move / down / up / click / wheel { x, y, button, count, dy }      the mouse, at physical screen pixels
#   key   { vk, down }   combo { vks }   text { text }                 the keyboard
#   appFind { process, title }  appFit { key, w, h }  appRect { key }  appFront { key }  appBack
#                                             one app's window (VS Code) fitted to the other device's shape, and back afterwards:
#                                             { key } / { x, y, w, h, dpi, front } in physical pixels / { back: n }
#   touch { pts: [{ id, x, y, s }] }          fingers (id 0..9, s: 0 down, 1 moved, 2 up) as Windows touch input; where Windows
#                                             can't take that, the first finger is the mouse
# Only the live session owns the fitted resolution, HDR setting and pointer.
# The desktop helper can start or stop for a screenshot while that session is active.
param([switch]$ManageDisplay)
$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [Text.Encoding]::UTF8; [Console]::InputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName System.Drawing, System.Windows.Forms
$desktopSource = @'
using System; using System.Runtime.InteropServices; using System.Threading; using System.Drawing; using System.Drawing.Imaging; using System.IO;
public class AlbDesk {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern bool SetPhysicalCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern uint SendInput(uint n, INPUT[] i, int size);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, IntPtr processId);
  [DllImport("user32.dll")] static extern IntPtr GetKeyboardLayout(uint thread);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern short VkKeyScanEx(char ch, IntPtr layout);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern uint MapVirtualKeyEx(uint key, uint map, IntPtr layout);
  [DllImport("user32.dll")] static extern short GetKeyState(int key);
  [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
  [DllImport("user32.dll")] static extern bool GetCursorInfo(ref CURSORINFO ci);
  [DllImport("user32.dll")] static extern bool DrawIconEx(IntPtr hdc, int x, int y, IntPtr icon, int w, int h, int step, IntPtr brush, int flags);
  [DllImport("user32.dll")] static extern bool GetIconInfo(IntPtr icon, out ICONINFO info);
  [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr o);
  [StructLayout(LayoutKind.Sequential)] struct POINT { public int X; public int Y; }
  [StructLayout(LayoutKind.Sequential)] struct CURSORINFO { public int cbSize; public int flags; public IntPtr hCursor; public POINT pt; }
  [StructLayout(LayoutKind.Sequential)] struct ICONINFO { public bool fIcon; public int xHot; public int yHot; public IntPtr hbmMask; public IntPtr hbmColor; }
  [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx; public int dy; public uint data; public uint flags; public uint time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort vk; public ushort scan; public uint flags; public uint time; public IntPtr extra; }
  [StructLayout(LayoutKind.Explicit)] struct U { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public U u; }
  static void Send(INPUT[] a) { SendInput((uint)a.Length, a, Marshal.SizeOf(typeof(INPUT))); }
  static INPUT M(uint flags, uint data) { var i = new INPUT(); i.type = 0; i.u.mi.flags = flags; i.u.mi.data = data; return i; }
  static INPUT K(ushort vk, ushort scan, uint flags) { var i = new INPUT(); i.type = 1; i.u.ki.vk = vk; i.u.ki.scan = scan; i.u.ki.flags = flags; return i; }
  static ImageCodecInfo jpeg = null;

  [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr w);
  [DllImport("user32.dll")] static extern int ReleaseDC(IntPtr w, IntPtr dc);
  [DllImport("gdi32.dll")] static extern bool StretchBlt(IntPtr d, int dx, int dy, int dw, int dh, IntPtr s, int sx, int sy, int sw, int sh, int rop);
  [DllImport("gdi32.dll")] static extern bool BitBlt(IntPtr d, int dx, int dy, int dw, int dh, IntPtr s, int sx, int sy, int rop);
  [DllImport("gdi32.dll")] static extern int SetStretchBltMode(IntPtr dc, int mode);
  [DllImport("gdi32.dll")] static extern bool SetBrushOrgEx(IntPtr dc, int x, int y, IntPtr old);
  // the picture of the last size, kept between frames (no new bitmap 10 times a second), and a fingerprint of the last frame:
  // an unchanged screen isn't encoded again
  static Bitmap pic = null; static long lastSum = 0; static string lastOut = "";
  public static string FrameId { get; private set; }
  static long lastQuality;
  // Copies and shrinks the screen in one step (StretchBlt, HALFTONE: smooth, not blocky) instead of copying the whole screen at
  // full size first and shrinking that: on a 2560x1440 screen about half the time per frame.
  public static string Shot(int x, int y, int w, int h, int max, long q) {
    double k = Math.Min(1.0, (double)max / w); int tw = Math.Max(1, (int)(w * k)), th = Math.Max(1, (int)(h * k));
    if (pic == null || pic.Width != tw || pic.Height != th) { if (pic != null) pic.Dispose(); pic = new Bitmap(tw, th, PixelFormat.Format24bppRgb); lastOut = ""; }
    IntPtr screen = GetDC(IntPtr.Zero);
    try {
      using (var g = Graphics.FromImage(pic)) {
        var hdc = g.GetHdc();
        try {
          if (k < 1) { SetStretchBltMode(hdc, 4); SetBrushOrgEx(hdc, 0, 0, IntPtr.Zero); StretchBlt(hdc, 0, 0, tw, th, screen, x, y, w, h, 0x00CC0020); }
          else BitBlt(hdc, 0, 0, tw, th, screen, x, y, 0x00CC0020);
          // the mouse pointer isn't in a screen copy: draw it in (at its normal size, so it stays easy to see on a small picture)
          var ci = new CURSORINFO(); ci.cbSize = Marshal.SizeOf(typeof(CURSORINFO));
          if (GetCursorInfo(ref ci) && ci.flags == 1) {
            ICONINFO ii; int hx = 0, hy = 0;
            if (GetIconInfo(ci.hCursor, out ii)) { hx = ii.xHot; hy = ii.yHot; if (ii.hbmMask != IntPtr.Zero) DeleteObject(ii.hbmMask); if (ii.hbmColor != IntPtr.Zero) DeleteObject(ii.hbmColor); }
            DrawIconEx(hdc, (int)((ci.pt.X - x) * k) - hx, (int)((ci.pt.Y - y) * k) - hy, ci.hCursor, 0, 0, 0, IntPtr.Zero, 3);
          }
        } finally { g.ReleaseHdc(hdc); }
      }
    } finally { ReleaseDC(IntPtr.Zero, screen); }
    // fingerprint: every 7th 64-bit word of the pixels; the same as last time = the same picture, no need to encode it
    var bd = pic.LockBits(new Rectangle(0, 0, tw, th), ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
    long sum = 0;
    try { int n = bd.Stride * th / 8; for (int i = 0; i < n; i += 7) sum = sum * 31 + Marshal.ReadInt64(bd.Scan0, i * 8); } finally { pic.UnlockBits(bd); }
    if (sum == lastSum && q == lastQuality && lastOut != "") return lastOut;
    if (jpeg == null) foreach (var c in ImageCodecInfo.GetImageEncoders()) if (c.MimeType == "image/jpeg") jpeg = c;
    using (var ep = new EncoderParameters(1))
    using (var ms = new MemoryStream()) {
      ep.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, q);
      pic.Save(ms, jpeg, ep);
      lastOut = tw + "," + th + "," + Convert.ToBase64String(ms.GetBuffer(), 0, (int)ms.Length);
      lastSum = sum; lastQuality = q; FrameId = Guid.NewGuid().ToString("N");
      return lastOut;
    }
  }
  // ---------- fingers: Windows touch input, as from a touchscreen (Windows hides the mouse pointer while you touch) ----------
  [StructLayout(LayoutKind.Sequential)] struct RECT { public int L; public int T; public int R; public int B; }
  [StructLayout(LayoutKind.Sequential)] struct PINFO { public int type; public uint id; public uint frame; public uint flags; public IntPtr device; public IntPtr hwnd; public POINT px; public POINT him; public POINT pxRaw; public POINT himRaw; public uint time; public uint history; public int data; public uint keys; public ulong perf; public int button; }
  [StructLayout(LayoutKind.Sequential)] struct PTOUCH { public PINFO p; public uint tflags; public uint mask; public RECT contact; public RECT contactRaw; public uint orientation; public uint pressure; }
  [DllImport("user32.dll", SetLastError = true)] static extern bool InitializeTouchInjection(uint max, uint mode);
  [DllImport("user32.dll", SetLastError = true)] static extern bool InjectTouchInput(uint n, [In] PTOUCH[] c);
  public static int TouchSize() { return Marshal.SizeOf(typeof(PTOUCH)); }
  static int touchWay = 0; static bool[] tDown = new bool[10]; static int[] tX = new int[10], tY = new int[10]; static int mouseFinger = -1;
  static PTOUCH Finger(int id, int x, int y, int s) {
    var c = new PTOUCH(); c.p.type = 2; c.p.id = (uint)id; c.p.px.X = x; c.p.px.Y = y;
    c.p.flags = s == 0 ? 0x10006u : s == 1 ? 0x20006u : 0x40000u;     // down|in range|in contact, update|in range|in contact, up
    return c;
  }
  public static string Touch(int[] ids, int[] xs, int[] ys, int[] st) {
    if (touchWay == 0) touchWay = InitializeTouchInjection(10, 1) ? 1 : -1;
    if (touchWay == 1) {
      var list = new System.Collections.Generic.List<PTOUCH>(); var seen = new bool[10];
      for (int i = 0; i < ids.Length; i++) {
        int id = ids[i], s = st[i]; if (id < 0 || id > 9 || seen[id]) continue;
        if (s == 0 && tDown[id]) s = 1;          // already down: a move
        if (s != 0 && !tDown[id]) continue;      // never down: nothing to move or lift
        seen[id] = true; tX[id] = xs[i]; tY[id] = ys[i]; list.Add(Finger(id, xs[i], ys[i], s));
      }
      for (int id = 0; id < 10; id++) if (tDown[id] && !seen[id]) list.Add(Finger(id, tX[id], tY[id], 1));    // every finger that's down, in each frame
      if (list.Count == 0) return "touch";
      var a = list.ToArray();
      if (InjectTouchInput((uint)a.Length, a)) { foreach (var c in a) tDown[c.p.id] = c.p.flags != 0x40000u; return "touch"; }
      // Windows didn't take it: the mouse from now on
      touchWay = -1; Array.Clear(tDown, 0, 10);
    }
    for (int i = 0; i < ids.Length; i++) {
      int id = ids[i], s = st[i];
      if (s == 0 && mouseFinger < 0) { mouseFinger = id; SetPhysicalCursorPos(xs[i], ys[i]); Send(new INPUT[] { M(2, 0) }); }
      else if (id == mouseFinger && s == 1) SetPhysicalCursorPos(xs[i], ys[i]);
      else if (id == mouseFinger && s == 2) { SetPhysicalCursorPos(xs[i], ys[i]); Send(new INPUT[] { M(4, 0) }); mouseFinger = -1; }
    }
    return "mouse";
  }
  static uint Down(string b) { return b == "right" ? 8u : b == "middle" ? 32u : 2u; }
  public static void Move(int x, int y) { SetPhysicalCursorPos(x, y); }
  public static void Press(int x, int y, string b, bool down) { SetPhysicalCursorPos(x, y); Send(new INPUT[] { M(down ? Down(b) : Down(b) * 2, 0) }); }
  public static void Click(int x, int y, string b, int count) {
    SetPhysicalCursorPos(x, y);
    int clicks = Math.Max(1, Math.Min(3, count));
    for (int c = 0; c < clicks; c++) {
      if (c > 0) Thread.Sleep(40);
      Send(new INPUT[] { M(Down(b), 0), M(Down(b) * 2, 0) });
    }
  }
  // game mode: the mouse moved by an amount, as a real mouse does, not to a place (games that turn the camera read only that);
  // buttons and the wheel wherever the pointer is
  public static void Rel(int dx, int dy) { var i = M(1, 0); i.u.mi.dx = dx; i.u.mi.dy = dy; Send(new INPUT[] { i }); }
  public static void PressHere(string b, bool down) { Send(new INPUT[] { M(down ? Down(b) : Down(b) * 2, 0) }); }
  public static void WheelHere(int dy, bool horizontal) { Send(new INPUT[] { M(horizontal ? 0x1000u : 0x0800u, (uint)dy) }); }
  public static void Wheel(int x, int y, int dy, bool horizontal) { SetPhysicalCursorPos(x, y); Send(new INPUT[] { M(horizontal ? 0x1000u : 0x0800u, (uint)dy) }); }
  static bool Ext(ushort vk) { return (vk >= 0x21 && vk <= 0x2E) || vk == 0x5B || vk == 0x5C || vk == 0x6F || vk == 0x90; }
  // a key by its position (scan code): the PC's keyboard layout decides the character, as on a keyboard plugged into it
  public static void Scan(ushort sc, bool down) { Send(new INPUT[] { K(0, sc, 8u | (down ? 0u : 2u)) }); }
  // the scan code goes with every key: games (DirectInput, raw input) read only that, and a key sent without it does nothing there
  static ushort Sc(ushort vk) { return (ushort)MapVirtualKeyEx(vk, 0, GetKeyboardLayout(GetWindowThreadProcessId(GetForegroundWindow(), IntPtr.Zero))); }
  public static void Key(ushort vk, bool down) { Send(new INPUT[] { K(vk, Sc(vk), (Ext(vk) ? 1u : 0u) | (down ? 0u : 2u)) }); }
  public static void Combo(ushort[] vks) {
    if (vks.Length == 0) return;
    var events = new INPUT[vks.Length * 2];
    for (int i = 0; i < vks.Length; i++) {
      ushort vk = vks[i]; uint flags = Ext(vk) ? 1u : 0u;
      ushort sc = Sc(vk);
      events[i] = K(vk, sc, flags);
      events[events.Length - 1 - i] = K(vk, sc, flags | 2u);
    }
    Send(events);
  }
  public static void Text(string s) {
    var events = new System.Collections.Generic.List<INPUT>();
    var layout = GetKeyboardLayout(GetWindowThreadProcessId(GetForegroundWindow(), IntPtr.Zero));
    bool caps = (GetKeyState(0x14) & 1) != 0, shift = GetAsyncKeyState(0x10) < 0;
    bool shortcut = GetAsyncKeyState(0x11) < 0 || GetAsyncKeyState(0x12) < 0 || GetAsyncKeyState(0x5B) < 0 || GetAsyncKeyState(0x5C) < 0;
    foreach (char ch in s) {
      if (ch == '\r') continue;
      if (ch == '\n' || ch == '\t') {
        ushort key = (ushort)(ch == '\n' ? 0x0D : 0x09);
        events.Add(K(key, 0, 0)); events.Add(K(key, 0, 2)); continue;
      }
      // Some apps only handle ordinary key events. Find the receiving window's
      // letter or digit and use Unicode for characters that need an IME or AltGr.
      bool letter = (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z');
      // Caps Lock shifts the digit row on some layouts (including German).
      bool digit = ch >= '0' && ch <= '9' && !caps;
      int mapped = !shortcut && (letter || digit || ch == ' ') ? VkKeyScanEx(ch, layout) : -1;
      if (mapped >= 0 && (mapped >> 8) <= 1) {
        ushort vk = (ushort)(mapped & 255), scan = (ushort)MapVirtualKeyEx(vk, 0, layout);
        bool needShift = ((mapped & 256) != 0) ^ (letter && caps);
        if (needShift || !shift) {
          if (needShift && !shift) events.Add(K(0xA0, 0x2A, 0));
          events.Add(K(vk, scan, 0)); events.Add(K(vk, scan, 2));
          if (needShift && !shift) events.Add(K(0xA0, 0x2A, 2));
          continue;
        }
      }
      events.Add(K(0, ch, 4)); events.Add(K(0, ch, 6));
    }
    if (events.Count > 0 && SendInput((uint)events.Count, events.ToArray(), Marshal.SizeOf(typeof(INPUT))) != (uint)events.Count)
      throw new InvalidOperationException("Windows could not deliver keyboard input to the active window.");
  }
  // ---------- the PC's own mouse pointer: hidden while someone uses the PC remotely with a mouse, or behind the cover ----------
  // Every standard Windows pointer becomes an empty one (so it's neither on the monitor nor in the video, and the other device shows
  // its own pointer, without delay); showing it again reloads the pointers chosen in Windows. Never lasting: signing out or
  // restarting brings them back too.
  [DllImport("user32.dll")] static extern IntPtr CreateCursor(IntPtr inst, int x, int y, int w, int h, byte[] and, byte[] xor);
  [DllImport("user32.dll")] static extern bool SetSystemCursor(IntPtr cur, uint id);
  [DllImport("user32.dll")] static extern bool SystemParametersInfo(uint action, uint p, IntPtr v, uint ini);
  static readonly uint[] POINTERS = { 32512, 32513, 32514, 32515, 32516, 32642, 32643, 32644, 32645, 32646, 32648, 32649, 32650, 32651, 32671, 32672 };
  public static void Pointer(bool hide) {
    if (!hide) { SystemParametersInfo(0x57, 0, IntPtr.Zero, 0); return; }      // SPI_SETCURSORS
    byte[] and = new byte[128], xor = new byte[128];
    for (int i = 0; i < 128; i++) and[i] = 0xFF;                               // 32x32, every pixel see-through
    foreach (uint id in POINTERS) SetSystemCursor(CreateCursor(IntPtr.Zero, 0, 0, 32, 32, and, xor), id);
  }
  // ---------- fit: the PC's monitor switches to the resolution closest to the other device's screen shape (no black bars) ----------
  // Only for the session: the change is temporary (CDS_FULLSCREEN, Windows' own setting stays), and "back" returns the monitor to
  // its own resolution. Which monitors were changed is kept in a file, so a copy of this ended by force puts them back next time.
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] public struct DEVMODE {
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dmDeviceName;
    public short dmSpecVersion, dmDriverVersion, dmSize, dmDriverExtra; public int dmFields;
    public int dmPositionX, dmPositionY, dmDisplayOrientation, dmDisplayFixedOutput;
    public short dmColor, dmDuplex, dmYResolution, dmTTOption, dmCollate;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dmFormName;
    public short dmLogPixels; public int dmBitsPerPel, dmPelsWidth, dmPelsHeight, dmDisplayFlags, dmDisplayFrequency, dmICMMethod, dmICMIntent, dmMediaType, dmDitherType, dmReserved1, dmReserved2, dmPanningWidth, dmPanningHeight;
  }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] public struct DISPDEV { public int cb; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string DeviceName; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceString; public int StateFlags; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceID; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceKey; }
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool EnumDisplayDevices(string dev, uint i, ref DISPDEV dd, uint flags);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool EnumDisplaySettings(string dev, int mode, ref DEVMODE dm);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int ChangeDisplaySettingsEx(string dev, ref DEVMODE dm, IntPtr hwnd, uint flags, IntPtr param);
  [DllImport("user32.dll", CharSet = CharSet.Unicode, EntryPoint = "ChangeDisplaySettingsEx")] static extern int ChangeDisplaySettingsBack(string dev, IntPtr dm, IntPtr hwnd, uint flags, IntPtr param);
  static readonly string FitFile = System.IO.Path.Combine(Environment.GetEnvironmentVariable("LOCALAPPDATA") ?? "", "Albatross", "fit-changed.txt");
  static System.Collections.Generic.List<string> fitted = new System.Collections.Generic.List<string>();
  public static int DevModeSize() { return Marshal.SizeOf(typeof(DEVMODE)); }
  static DEVMODE NewMode() { var m = new DEVMODE(); m.dmSize = (short)Marshal.SizeOf(typeof(DEVMODE)); return m; }
  // the monitor whose top left corner is at (x, y), switched to the mode nearest in shape to w:h (the biggest of those, never above
  // its own size); "W,H" of what it is now, or "" when nothing changed
  public static string Fit(int x, int y, int w, int h) {
    if (w <= 0 || h <= 0) return "";
    double want = Math.Log((double)w / h);
    var dd = new DISPDEV(); dd.cb = Marshal.SizeOf(typeof(DISPDEV));
    for (uint i = 0; EnumDisplayDevices(null, i, ref dd, 0); i++, dd.cb = Marshal.SizeOf(typeof(DISPDEV))) {
      if ((dd.StateFlags & 1) == 0) continue;                                  // attached to the desktop
      var cur = NewMode(); if (!EnumDisplaySettings(dd.DeviceName, -1, ref cur)) continue;
      if (cur.dmPositionX != x || cur.dmPositionY != y) continue;
      var native = NewMode();
      if (!EnumDisplaySettings(dd.DeviceName, -2, ref native)) native = cur;
      DEVMODE best = cur; double bestShape = double.MaxValue, bestSize = double.MaxValue;
      var m = NewMode();
      for (int k = 0; EnumDisplaySettings(dd.DeviceName, k, ref m); k++, m = NewMode()) {
        if (m.dmBitsPerPel != 32 || Math.Max(m.dmPelsWidth, m.dmPelsHeight) > Math.Max(native.dmPelsWidth, native.dmPelsHeight) || Math.Min(m.dmPelsWidth, m.dmPelsHeight) < 600) continue;
        double diff = Math.Abs(Math.Log((double)m.dmPelsWidth / m.dmPelsHeight) - want);
        double size = Math.Abs(Math.Log((double)m.dmPelsWidth * m.dmPelsHeight / ((double)w * h)));
        if (diff < bestShape || (diff == bestShape && (size < bestSize ||
            (size == bestSize && m.dmDisplayFrequency == cur.dmDisplayFrequency)))) {
          bestShape = diff; bestSize = size; best = m;
        }
      }
      // Some drivers accept a viewport-sized mode even when their enumerated list contains only presets.
      double scale = Math.Min(1.0, Math.Min((double)native.dmPelsWidth / w, (double)native.dmPelsHeight / h));
      var exact = cur;
      exact.dmPelsWidth = 2 * (int)Math.Round(w * scale / 2);
      exact.dmPelsHeight = 2 * (int)Math.Round(h * scale / 2);
      exact.dmFields = 0x80000 | 0x100000 | 0x400000;
      if (bestShape > 0.001 && Math.Min(exact.dmPelsWidth, exact.dmPelsHeight) >= 600 &&
          ChangeDisplaySettingsEx(dd.DeviceName, ref exact, IntPtr.Zero, 0x2, IntPtr.Zero) == 0) best = exact; // CDS_TEST
      if (best.dmPelsWidth == cur.dmPelsWidth && best.dmPelsHeight == cur.dmPelsHeight) return "";
      best.dmFields = 0x80000 | 0x100000 | 0x400000;                         // width, height, refresh rate
      var windows = best.dmPelsWidth < cur.dmPelsWidth || best.dmPelsHeight < cur.dmPelsHeight
        ? Albatross.Remote.DesktopWindows.OnDisplay(dd.DeviceName) : null;
      if (ChangeDisplaySettingsEx(dd.DeviceName, ref best, IntPtr.Zero, 0x4, IntPtr.Zero) != 0) return "";   // CDS_FULLSCREEN: temporary
      if (!fitted.Contains(dd.DeviceName)) fitted.Add(dd.DeviceName);
      try { System.IO.Directory.CreateDirectory(System.IO.Path.GetDirectoryName(FitFile)); System.IO.File.WriteAllLines(FitFile, fitted.ToArray()); } catch { }
      if (windows != null) Albatross.Remote.DesktopWindows.AfterFit(dd.DeviceName, windows);
      return best.dmPelsWidth + "," + best.dmPelsHeight;
    }
    return "";
  }
  public static int FitBack() {
    if (fitted.Count == 0) try { fitted.AddRange(System.IO.File.ReadAllLines(FitFile)); } catch { }
    int n = 0; foreach (var d in fitted) if (ChangeDisplaySettingsBack(d, IntPtr.Zero, IntPtr.Zero, 0, IntPtr.Zero) == 0) { n++; Albatross.Remote.DesktopWindows.AfterRestore(d); }
    fitted.Clear(); try { System.IO.File.Delete(FitFile); } catch { }
    return n;
  }
  // ---------- HDR: off while the screen goes out as video (an HDR desktop comes out washed out and blooming in the video) ----------
  // Every monitor that has HDR on gets it switched off (Windows' own setting, as in Settings → Display), and back on afterwards.
  // Which ones is also kept in a file, so a copy of this that was ended by force still gets them back the next time it starts.
  [DllImport("user32.dll")] static extern int GetDisplayConfigBufferSizes(uint flags, out uint np, out uint nm);
  [DllImport("user32.dll")] static extern int QueryDisplayConfig(uint flags, ref uint np, IntPtr paths, ref uint nm, IntPtr modes, IntPtr topo);
  [DllImport("user32.dll")] static extern int DisplayConfigGetDeviceInfo(IntPtr pkt);
  [DllImport("user32.dll")] static extern int DisplayConfigSetDeviceInfo(IntPtr pkt);
  static readonly string HdrFile = System.IO.Path.Combine(Environment.GetEnvironmentVariable("LOCALAPPDATA") ?? "", "Albatross", "hdr-off.txt");
  static System.Collections.Generic.List<int[]> hdrOff = new System.Collections.Generic.List<int[]>();
  static void Head(IntPtr g, int type, int size, int[] t) { Marshal.WriteInt32(g, 0, type); Marshal.WriteInt32(g, 4, size); Marshal.WriteInt32(g, 8, t[0]); Marshal.WriteInt32(g, 12, t[1]); Marshal.WriteInt32(g, 16, t[2]); }
  static bool SetHdr(int[] t, bool on) {
    IntPtr g = Marshal.AllocHGlobal(24);
    try { Head(g, 10, 24, t); Marshal.WriteInt32(g, 20, on ? 1 : 0); return DisplayConfigSetDeviceInfo(g) == 0; } finally { Marshal.FreeHGlobal(g); }   // SET_ADVANCED_COLOR_STATE
  }
  // off: switches HDR off where it's on and says how many; on: switches those back on
  public static int Hdr(bool off) {
    if (!off) {
      if (hdrOff.Count == 0) try { foreach (var l in System.IO.File.ReadAllLines(HdrFile)) { var p = l.Split(','); if (p.Length == 3) hdrOff.Add(new int[] { int.Parse(p[0]), int.Parse(p[1]), int.Parse(p[2]) }); } } catch { }
      int back = 0; foreach (var t in hdrOff) if (SetHdr(t, true)) back++;
      hdrOff.Clear(); try { System.IO.File.Delete(HdrFile); } catch { }
      return back;
    }
    uint np, nm; if (GetDisplayConfigBufferSizes(2, out np, out nm) != 0) return 0;          // QDC_ONLY_ACTIVE_PATHS
    IntPtr paths = Marshal.AllocHGlobal((int)(72 * np)), modes = Marshal.AllocHGlobal((int)(64 * nm)), g = Marshal.AllocHGlobal(32);
    int n = 0;
    try {
      if (QueryDisplayConfig(2, ref np, paths, ref nm, modes, IntPtr.Zero) != 0) return 0;
      for (int i = 0; i < np; i++) {
        int o = i * 72 + 20, lo = Marshal.ReadInt32(paths, o), hi = Marshal.ReadInt32(paths, o + 4), id = Marshal.ReadInt32(paths, o + 8);   // the path's target
        int[] t = new int[] { lo, hi, id };
        if (hdrOff.Exists(x => x[0] == lo && x[1] == hi && x[2] == id)) continue;
        Head(g, 9, 32, t); for (int k = 20; k < 32; k += 4) Marshal.WriteInt32(g, k, 0);                                // GET_ADVANCED_COLOR_INFO
        if (DisplayConfigGetDeviceInfo(g) != 0 || (Marshal.ReadInt32(g, 20) & 2) == 0) continue;                         // advancedColorEnabled
        if (SetHdr(t, false)) { hdrOff.Add(t); n++; }
      }
      if (hdrOff.Count > 0) try { System.IO.Directory.CreateDirectory(System.IO.Path.GetDirectoryName(HdrFile)); System.IO.File.WriteAllLines(HdrFile, hdrOff.ConvertAll(x => x[0] + "," + x[1] + "," + x[2]).ToArray()); } catch { }
    } finally { Marshal.FreeHGlobal(paths); Marshal.FreeHGlobal(modes); Marshal.FreeHGlobal(g); }
    return n;
  }
}
'@
Add-Type -ReferencedAssemblies System.Drawing,System.Core -TypeDefinition ($desktopSource + [Environment]::NewLine + [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'remote-windows.cs')))
[void][AlbDesk]::SetProcessDPIAware()
[Albatross.Remote.DesktopWindows]::PhysicalPixels()
function Restore-Display {
  if ($ManageDisplay) {
    [AlbDesk]::Pointer($false)
    [void][AlbDesk]::Hdr($false)
    [void][AlbDesk]::FitBack()
  }
}
Restore-Display
[Console]::Out.WriteLine("@@ready")
function Num($v, $d = 0) { if ($null -eq $v) { return $d }; return [int]$v }
function AppJson($r) {
  if (-not $r) { return '{}' }
  $p = $r.Split(","); return '{"x":' + $p[0] + ',"y":' + $p[1] + ',"w":' + $p[2] + ',"h":' + $p[3] + ',"dpi":' + $p[4] + ',"front":' + ($p[5] -eq "1").ToString().ToLower() + '}'
}
while ($true) {
  $line = [Console]::In.ReadLine(); if ($null -eq $line) { break }
  $id = ""
  try {
    $j = ConvertFrom-Json $line; $id = $j.id; $a = $j.arg; $out = '{"ok":true}'
    switch ($j.cmd) {
      "screens" {
        $out = ConvertTo-Json -Compress -Depth 3 @{ screens = @([Albatross.Remote.DesktopWindows]::Displays()) }
      }
      "windows" { $out = ConvertTo-Json -Compress -Depth 3 @{ windows = @([Albatross.Remote.DesktopWindows]::Windows()) } }
      "bringWindow" { [Albatross.Remote.DesktopWindows]::BringHere([string]$a.key, [string]$a.display) }
      "shot" {
        $r = [AlbDesk]::Shot((Num $a.x), (Num $a.y), (Num $a.w 1280), (Num $a.h 720), (Num $a.max 1280), [long](Num $a.q 60))
        if ($a.since -eq [AlbDesk]::FrameId) { $out = '{}' }
        else {
          $p = $r.Split(",", 3); $out = '{"id":"' + [AlbDesk]::FrameId + '","w":' + $p[0] + ',"h":' + $p[1] + ',"img":"' + $p[2] + '"}'
        }
      }
      "move" { [AlbDesk]::Move((Num $a.x), (Num $a.y)) }
      "down" { [AlbDesk]::Press((Num $a.x), (Num $a.y), [string]$a.button, $true) }
      "up" { [AlbDesk]::Press((Num $a.x), (Num $a.y), [string]$a.button, $false) }
      "click" { [AlbDesk]::Click((Num $a.x), (Num $a.y), [string]$a.button, (Num $a.count 1)) }
      "wheel" { [AlbDesk]::Wheel((Num $a.x), (Num $a.y), (Num $a.dy), [bool]$a.horizontal) }
      "rel" { [AlbDesk]::Rel((Num $a.dx), (Num $a.dy)) }
      "press" { [AlbDesk]::PressHere([string]$a.button, [bool]$a.down) }
      "wheelHere" { [AlbDesk]::WheelHere((Num $a.dy), [bool]$a.horizontal) }
      "touch" { $p = @($a.pts); $out = '{"via":"' + [AlbDesk]::Touch([int[]]@($p.id), [int[]]@($p.x), [int[]]@($p.y), [int[]]@($p.s)) + '"}' }
      "key" { [AlbDesk]::Key([uint16](Num $a.vk), [bool]$a.down) }
      "scan" { [AlbDesk]::Scan([uint16](Num $a.sc), [bool]$a.down) }
      "combo" { [AlbDesk]::Combo([uint16[]]@($a.vks)) }
      "text" { [AlbDesk]::Text([string]$a.text) }
      "pointer" { [AlbDesk]::Pointer([bool]$a.hide) }
      "hdr" { $out = '{"changed":' + [AlbDesk]::Hdr([bool]$a.off) + '}' }
      "fit" { if ($a.back) { $out = '{"back":' + [AlbDesk]::FitBack() + '}' } else { $r = [AlbDesk]::Fit((Num $a.x), (Num $a.y), (Num $a.w), (Num $a.h)); if ($r) { $p = $r.Split(","); $out = '{"w":' + $p[0] + ',"h":' + $p[1] + '}' } else { $out = '{}' } } }
      "appFind" { $out = ConvertTo-Json -Compress @{ key = [Albatross.Remote.DesktopWindows]::FindApp([string]$a.process, [string]$a.title) } }
      "appFit" { $out = AppJson ([Albatross.Remote.DesktopWindows]::FitApp([string]$a.key, (Num $a.w), (Num $a.h))) }
      "appRect" { $out = AppJson ([Albatross.Remote.DesktopWindows]::AppRect([string]$a.key)) }
      "appFront" { [Albatross.Remote.DesktopWindows]::Front([string]$a.key) }
      "appBack" { $out = '{"back":' + [Albatross.Remote.DesktopWindows]::GiveBack() + '}' }
      default { throw "Unknown remote desktop command" }
    }
    [Console]::Out.WriteLine("@@" + $id + " " + $out)
  } catch { [Console]::Out.WriteLine("@@" + $id + " " + (ConvertTo-Json -Compress @{ error = ($_.Exception.Message -replace "[\r\n]+", " ") })) }
}
Restore-Display
[void][Albatross.Remote.DesktopWindows]::GiveBack()     # a window lent to another device goes back when this helper ends
