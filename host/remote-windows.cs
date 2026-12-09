namespace Albatross.Remote {
    using System;
    using System.Collections.Generic;
    using System.Drawing;
    using System.Linq;
    using System.Runtime.InteropServices;
    using System.Text;
    using System.Threading;

    public static class DesktopWindows {
        [StructLayout(LayoutKind.Sequential)] struct Bounds {
            public int left,top,right,bottom;
            public Rectangle Rectangle { get { return Rectangle.FromLTRB(left,top,right,bottom); } }
        }
        [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] struct MonitorInfo {
            public int size;
            public Bounds bounds,work;
            public int flags;
            [MarshalAs(UnmanagedType.ByValTStr,SizeConst=32)] public string device;
        }
        delegate bool MonitorCallback(IntPtr monitor,IntPtr dc,IntPtr rect,IntPtr data);
        delegate bool WindowCallback(IntPtr window,IntPtr data);
        [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr dc,IntPtr rect,MonitorCallback callback,IntPtr data);
        [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern bool GetMonitorInfo(IntPtr monitor,ref MonitorInfo info);
        [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr window,uint flags);
        [DllImport("user32.dll")] static extern bool EnumWindows(WindowCallback callback,IntPtr data);
        [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
        [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr window);
        [DllImport("user32.dll")] static extern bool IsHungAppWindow(IntPtr window);
        [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
        [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr window);
        [DllImport("user32.dll")] static extern IntPtr GetLastActivePopup(IntPtr window);
        [DllImport("user32.dll")] static extern IntPtr GetShellWindow();
        [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr window,int index);
        [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window,out uint process);
        [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr window,StringBuilder name,int length);
        [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr window,StringBuilder title,int length);
        [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window,out Bounds rect);
        [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr window,int attr,out int value,int size);
        [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr window,int command);
        [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
        [DllImport("user32.dll",SetLastError=true)] static extern bool SetWindowPos(IntPtr window,IntPtr after,int x,int y,int w,int h,uint flags);
        [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
        public static void PhysicalPixels() {
            try { SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch(EntryPointNotFoundException) {}
        }

        public sealed class Display {
            public int i,x,y,w,h;
            public bool primary;
            public string name;
            internal IntPtr monitor;
            internal Rectangle work;
        }
        public static Display[] Displays() {
            var list=new List<Display>();
            EnumDisplayMonitors(IntPtr.Zero,IntPtr.Zero,delegate(IntPtr m,IntPtr dc,IntPtr rect,IntPtr data) {
                var info=new MonitorInfo(); info.size=Marshal.SizeOf(info);
                if(GetMonitorInfo(m,ref info)) {
                    var r=info.bounds.Rectangle;
                    list.Add(new Display{i=list.Count,x=r.X,y=r.Y,w=r.Width,h=r.Height,primary=(info.flags&1)!=0,
                        name=info.device,monitor=m,work=info.work.Rectangle});
                }
                return true;
            },IntPtr.Zero);
            return list.ToArray();
        }
        static Display DisplayNamed(string name) {
            return Array.Find(Displays(),d=>String.Equals(d.name,name,StringComparison.OrdinalIgnoreCase));
        }
        public sealed class AppWindow {
            public string key,title;
            internal IntPtr handle;
            internal Rectangle beforeFit;
        }
        static string Key(IntPtr window) {
            uint process; GetWindowThreadProcessId(window,out process);
            return process.ToString()+"-"+window.ToInt64().ToString();
        }
        static bool AppSurface(IntPtr h) {
            if(!IsWindowVisible(h) || h==GetShellWindow() || (GetWindowLong(h,-20)&0x08000000)!=0) return false; // WS_EX_NOACTIVATE
            var name=new StringBuilder(128); GetClassName(h,name,name.Capacity);
            switch(name.ToString()) {
                case "Progman": case "WorkerW": case "Shell_TrayWnd": case "Shell_SecondaryTrayWnd": return false;
            }
            int cloaked;
            return DwmGetWindowAttribute(h,14,out cloaked,4)!=0 || cloaked==0;
        }
        public static AppWindow[] Windows() {
            var list=new List<AppWindow>();
            EnumWindows(delegate(IntPtr h,IntPtr data) {
                if(AppSurface(h) && (GetWindowLong(h,-20)&0x80)==0) { // skip floating tool palettes
                    var title=new StringBuilder(512);
                    if(GetWindowText(h,title,title.Capacity)>0)
                        list.Add(new AppWindow{key=Key(h),title=title.ToString(),handle=h});
                }
                return true;
            },IntPtr.Zero);
            return list.ToArray();
        }
        static Rectangle Clamp(Rectangle r,Rectangle work,bool resizable) {
            int w=resizable?Math.Min(r.Width,work.Width):r.Width;
            int h=resizable?Math.Min(r.Height,work.Height):r.Height;
            int x=Math.Max(work.Left,Math.Min(r.Left,work.Right-w));
            int y=Math.Max(work.Top,Math.Min(r.Top,work.Bottom-h));
            return new Rectangle(x,y,w,h);
        }
        static Rectangle Place(IntPtr h,Rectangle work,bool activate) {
            Bounds bounds;
            if(IsHungAppWindow(h)) throw new InvalidOperationException("The app is not responding.");
            if(!GetWindowRect(h,out bounds) || work.Width<=0 || work.Height<=0) throw new InvalidOperationException("The window or screen is no longer available.");
            bool resizable = (GetWindowLong(h,-16) & 0x40000) != 0; // WS_THICKFRAME
            // An app may resize itself at the new monitor's DPI during the first move.
            for (int attempt = 0; attempt < 2; attempt++) {
                var current = bounds.Rectangle;
                var target = Clamp(current, work, resizable);
                if (target == current && (!activate || attempt > 0)) break;
                // Preserve ownership and, for automatic corrections, focus and stacking order.
                uint flags = 0x200u | (activate ? 0u : 0x14u);
                if (!SetWindowPos(h, IntPtr.Zero, target.X, target.Y, target.Width, target.Height, flags))
                    throw new InvalidOperationException("Windows could not move this window.");
                if (!GetWindowRect(h, out bounds)) throw new InvalidOperationException("The window closed.");
                if (target == bounds.Rectangle) break;
            }
            return bounds.Rectangle;
        }
        static void Bring(IntPtr h,Rectangle work,bool activate) {
            bool maximized=IsZoomed(h);
            if(maximized || IsIconic(h)) {
                ShowWindowAsync(h,9); // SW_RESTORE
                for(int i=0;i<30 && (IsIconic(h) || IsZoomed(h));i++) Thread.Sleep(20);
                if(IsIconic(h) || IsZoomed(h)) throw new InvalidOperationException("Windows could not restore this window.");
            }
            try {
                var placed = Place(h, work, activate);
                if (!work.IntersectsWith(placed) || placed.Top < work.Top-12 || placed.Left < work.Left-12)
                    throw new InvalidOperationException("The app did not accept the new position.");
            } finally { if (maximized) ShowWindowAsync(h,3); }
            if(activate) SetForegroundWindow(h);
        }
        public static void BringHere(string key,string device) {
            var display=DisplayNamed(device);
            if(display==null) throw new InvalidOperationException("The selected display disconnected. Choose a screen again.");
            var app=Array.Find(Windows(),w=>w.key==key);
            if(app==null) throw new InvalidOperationException("This window closed. Choose an open window again.");
            IntPtr h=app.handle;
            var popup=IsWindowEnabled(h)?h:GetLastActivePopup(h);
            bool dialog=popup!=IntPtr.Zero && popup!=h && AppSurface(popup);
            Bring(h,display.work,!dialog);
            if(dialog) Bring(popup,display.work,true);
        }

        // Record normal windows on the fitted display before the monitor shrinks. Windows on
        // another monitor must keep their positions even if the new desktop layout overlaps them.
        internal static AppWindow[] OnDisplay(string device) {
            var d=DisplayNamed(device);
            if(d==null) return new AppWindow[0];
            return Array.FindAll(Windows(),delegate(AppWindow app) {
                Bounds bounds; var h=app.handle;
                if(IsIconic(h) || IsZoomed(h) || MonitorFromWindow(h,0)!=d.monitor || !GetWindowRect(h,out bounds)) return false;
                app.beforeFit=bounds.Rectangle;
                return true;
            });
        }
        sealed class Adjustment {
            internal AppWindow app;
            internal Rectangle original,placed;
            internal string device;
        }
        static readonly Dictionary<string,Adjustment> adjustments=new Dictionary<string,Adjustment>();
        internal static void AfterFit(string device,AppWindow[] apps) {
            var d=DisplayNamed(device);
            if(d==null) return;
            foreach(var app in apps) {
                var h=app.handle; Bounds b;
                if(Key(h)!=app.key || !AppSurface(h) || IsIconic(h) || IsZoomed(h) || !GetWindowRect(h,out b)) continue;
                var before=b.Rectangle;
                if(d.work.Contains(before)) continue;
                try {
                    var after=Place(h,d.work,false);
                    if(after==before) continue;
                    Adjustment prior;
                    if(adjustments.TryGetValue(app.key,out prior) && prior.placed==before) prior.placed=after;
                    else adjustments[app.key]=new Adjustment{app=app,original=app.beforeFit,placed=after,device=device};
                } catch(InvalidOperationException) {}
            }
        }
        internal static void AfterRestore(string device) {
            foreach(var a in adjustments.Values.Where(item=>item.device==device).ToArray()) {
                adjustments.Remove(a.app.key);
                Bounds b; var h=a.app.handle; var r=a.original;
                if(Key(h)==a.app.key && !IsHungAppWindow(h) && !IsIconic(h) && !IsZoomed(h) && GetWindowRect(h,out b) && b.Rectangle==a.placed)
                    SetWindowPos(h,IntPtr.Zero,r.X,r.Y,r.Width,r.Height,0x214); // leave subsequent user moves alone
            }
        }
    }
}
