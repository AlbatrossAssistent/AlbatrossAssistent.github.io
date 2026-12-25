using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using Albatross.Uia;
using Element = Albatross.Uia.IUIAutomationElement;

// Pictures and stickers. WhatsApp only exposes names and positions, so a picture is cut out of WhatsApp's own window
// (never the screen: other windows are not in it). Anything outside the visible conversation stays out.
internal sealed partial class WhatsAppBridge {
    static readonly Regex PictureName = new Regex(@"^(Open (picture|photo|image)|(Bild|Foto) öffnen)$", RegexOptions.IgnoreCase);
    static readonly Regex StickerName = new Regex(@"^Sticker\b", RegexOptions.IgnoreCase);
    static readonly Regex SendSticker = new Regex(@"^(Send\b.*\bsticker|.*\bSticker\b.*\bsenden)$", RegexOptions.IgnoreCase | RegexOptions.Singleline);
    static readonly Regex AttachPicture = new Regex(@"^(Photos (&|and) videos|Fotos (&|und) Videos)$", RegexOptions.IgnoreCase);

    [StructLayout(LayoutKind.Sequential)] struct Box { public int left, top, right, bottom; }
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr handle, out Box box);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr handle);
    [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr handle, IntPtr dc, uint flags);
    delegate bool WindowProc(IntPtr handle, IntPtr value);
    [DllImport("user32.dll")] static extern bool EnumWindows(WindowProc proc, IntPtr value);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr handle);
    [DllImport("user32.dll")] static extern bool IsWindow(IntPtr handle);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr handle, StringBuilder name, int size);
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr handle, uint relation);
    [DllImport("user32.dll")] static extern IntPtr GetDlgItem(IntPtr dialog, int id);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string kind, string title);
    [DllImport("user32.dll",CharSet=CharSet.Unicode,EntryPoint="SendMessageTimeout")] static extern IntPtr SendText(IntPtr handle,uint message,UIntPtr value,string text,uint options,uint timeout,out UIntPtr result);
    [DllImport("user32.dll",CharSet=CharSet.Unicode,EntryPoint="SendMessageTimeout")] static extern IntPtr GetText(IntPtr handle,uint message,UIntPtr size,StringBuilder text,uint options,uint timeout,out UIntPtr result);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr handle,uint message,IntPtr value,IntPtr data);

    static string MediaKind(string name) {
        return PictureName.IsMatch(name) ? "picture" : StickerName.IsMatch(name) ? "sticker" : null;
    }
    sealed class Media {
        public string key, kind;
        internal Element element;
    }
    List<Media> MediaIn(Chat c, Element row, RowNode node) {
        var found=new List<Media>();
        foreach(var n in node.Nodes()) {
            var kind=n.role=="button" ? MediaKind(n.name) : null;
            if(kind!=null) found.Add(new Media{key=Key("media",c.view,Id(row),found.Count.ToString()),kind=kind,element=n.element});
        }
        return found;
    }
    Media FindMedia(Chat c, string key, out Element row) {
        var cache=RowCache();
        foreach(var r in Desc(c.panel,"row")) {
            var hit=MediaIn(c,r,new RowNode(r.BuildUpdatedCache(cache))).FirstOrDefault(m=>m.key==key);
            if(hit!=null) { row=r; return hit; }
        }
        row=null;
        return null;
    }
    static Rectangle Area(Element e) {
        var r=e.CurrentBoundingRectangle;
        return Rectangle.FromLTRB(r.left,r.top,Math.Max(r.left,r.right),Math.Max(r.top,r.bottom));
    }
    Bitmap Capture(out Point origin) {
        if(IsIconic(windowHandle)) throw Error("WhatsApp is minimised on the PC. Open its window to see pictures.");
        Box box;
        if(!GetWindowRect(windowHandle,out box) || box.right<=box.left || box.bottom<=box.top) throw Error("The WhatsApp window could not be read.");
        origin=new Point(box.left,box.top);
        var bitmap=new Bitmap(box.right-box.left,box.bottom-box.top,PixelFormat.Format24bppRgb);
        using(var g=Graphics.FromImage(bitmap)) {
            var dc=g.GetHdc();
            bool ok;
            try { ok=PrintWindow(windowHandle,dc,2); } finally { g.ReleaseHdc(dc); }
            if(!ok) { bitmap.Dispose(); throw Error("The WhatsApp window could not be read."); }
        }
        return bitmap;
    }
    // Nothing drawn there yet: one flat colour.
    static bool Flat(Bitmap b) {
        var seen=new HashSet<int>();
        for(int x=0;x<16;x++) for(int y=0;y<16;y++) seen.Add(b.GetPixel(b.Width*x/16,b.Height*y/16).ToArgb());
        return seen.Count<3;
    }
    static Bitmap Cut(Bitmap window, Point origin, Rectangle area) {
        area.Offset(-origin.X,-origin.Y);
        area.Intersect(new Rectangle(0,0,window.Width,window.Height));
        if(area.Width<16 || area.Height<16) return null;
        var part=window.Clone(area,PixelFormat.Format24bppRgb);
        if(!Flat(part)) return part;
        part.Dispose();
        return null;
    }
    static void WriteJpeg(Bitmap b, Stream to, long quality) {
        using(var options=new EncoderParameters(1)) {
            options.Param[0]=new EncoderParameter(System.Drawing.Imaging.Encoder.Quality,quality);
            b.Save(to,ImageCodecInfo.GetImageEncoders().First(e=>e.MimeType=="image/jpeg"),options);
        }
    }
    static string DataUrl(Bitmap b, bool sharp) {
        using(var stream=new MemoryStream()) {
            if(sharp) b.Save(stream,ImageFormat.Png); else WriteJpeg(b,stream,88L);
            return "data:image/"+(sharp?"png":"jpeg")+";base64,"+Convert.ToBase64String(stream.ToArray());
        }
    }
    // The part of the window that shows messages: below the chat's title, above the reply box.
    static Rectangle Viewport(Chat c) {
        var panel=Area(c.panel);
        int top=Area(c.header).Bottom, bottom=c.footer==null?panel.Bottom:Area(c.footer).Top;
        return Rectangle.FromLTRB(panel.Left,Math.Max(panel.Top,top),panel.Right,Math.Max(top,Math.Min(panel.Bottom,bottom)));
    }
    sealed class Picture { public string key, image; }
    object Pictures(string chat, ICollection<string> keys, bool show) {
        var c=Require(chat);
        if(show && keys.Count==1) {
            Element row;
            var one=FindMedia(c,keys.First(),out row);
            if(one==null) throw Error("Those messages have moved. Return to the latest messages.");
            var scroll=one.element.GetCurrentPattern(10017) as IUIAutomationScrollItemPattern;
            if(scroll==null) throw Error("Scroll to this picture in WhatsApp on the PC.");
            scroll.ScrollIntoView();
            Thread.Sleep(900);
            c=Require(chat);
        }
        var wanted=new HashSet<string>(keys);
        var found=new List<Media>();
        var cache=RowCache();
        foreach(var row in Desc(c.panel,"row"))
            found.AddRange(MediaIn(c,row,new RowNode(row.BuildUpdatedCache(cache))).Where(m=>wanted.Contains(m.key)));
        var pictures=new List<Picture>();
        var view=Viewport(c);
        var places=found.ToDictionary(m=>m.key,m=>Area(m.element));
        if(places.Values.Any(a=>Rectangle.Intersect(a,view).Height>0)) {
            Point origin;
            using(var window=Capture(out origin)) foreach(var m in found) {
                // A scroll during the capture would show something else at this place.
                var area=places[m.key];
                if(Area(m.element)!=area) continue;
                var seen=Rectangle.Intersect(area,view);
                bool whole=seen==area || (show && seen.Height>=Math.Min(area.Height,view.Height)-8);
                if(!whole) continue;
                using(var part=Cut(window,origin,seen)) if(part!=null) pictures.Add(new Picture{key=m.key,image=DataUrl(part,m.kind=="sticker")});
            }
        }
        Require(chat);
        return new {pictures};
    }
    HashSet<string> Controls(string role) { return new HashSet<string>(Desc(doc,role).Select(Id)); }
    List<Element> NewControls(string role, HashSet<string> before) { return Desc(doc,role).Where(e=>!before.Contains(Id(e))).ToList(); }
    // Opens the picture in WhatsApp's own viewer, takes it at full height and closes the viewer again.
    object Photo(string chat, string key) {
        var c=Require(chat);
        Element row;
        var m=FindMedia(c,key,out row);
        if(m==null || m.kind!="picture") throw Error("Those messages have moved. Return to the latest messages.");
        var buttons=Controls("button");
        var images=Controls("img");
        Invoke(m.element);
        Element close=null, large=null;
        try {
            Await(()=>{
                close=NewControls("button",buttons).FirstOrDefault(b=>Is(Name(b),"Close","Schließen"));
                large=NewControls("img",images).Where(e=>Area(e).Height>150).OrderByDescending(e=>Area(e).Width*(long)Area(e).Height).FirstOrDefault();
                return close!=null && large!=null;
            });
            Rectangle area=Area(large);
            for(int i=0;i<12;i++) { Thread.Sleep(150); var next=Area(large); if(next==area && i>2) break; area=next; }
            Point origin;
            using(var window=Capture(out origin)) using(var part=Cut(window,origin,area)) {
                if(part==null) throw Error("WhatsApp is still loading this picture. Try again.");
                return new {image=DataUrl(part,false)};
            }
        } finally {
            if(close==null) close=NewControls("button",buttons).FirstOrDefault(b=>Is(Name(b),"Close","Schließen"));
            if(close!=null) try { Invoke(close); } catch(COMException) { /* The viewer can detach while closing. */ }
        }
    }

    // ---------- the PC's own sticker panel ----------
    // A tiny 12x12 colour copy, as text: finds the same sticker again after the panel was closed.
    static string Print(Bitmap b) {
        using(var small=new Bitmap(12,12,PixelFormat.Format24bppRgb)) {
            using(var g=Graphics.FromImage(small)) { g.InterpolationMode=InterpolationMode.HighQualityBicubic; g.DrawImage(b,new Rectangle(0,0,12,12)); }
            var text=new StringBuilder();
            for(int i=0;i<144;i++) { var p=small.GetPixel(i%12,i/12); text.Append(p.R.ToString("x2")).Append(p.G.ToString("x2")).Append(p.B.ToString("x2")); }
            return text.ToString();
        }
    }
    // Average difference per colour value, 0 (same) to 255.
    static double Distance(string a, string b) {
        if(a.Length!=864 || b.Length!=864) return 255;
        double sum=0;
        for(int i=0;i<864;i+=2) sum+=Math.Abs(Convert.ToInt32(a.Substring(i,2),16)-Convert.ToInt32(b.Substring(i,2),16));
        return sum/432;
    }
    sealed class Sticker {
        public string name, print, image;
        internal Element element;
    }
    static bool PanelButton(Element e) { return Is(Name(e),"Emojis, GIFs, Stickers","Emojis, GIFs, Sticker","Emojis, GIFs und Sticker"); }
    List<Element> StickerButtons() {
        return Desc(doc,"button").Where(e=>SendSticker.IsMatch(Name(e)) && e.CurrentIsOffscreen==0 && Area(e).Width>40 && Area(e).Height>40).ToList();
    }
    void CloseStickers(string chat) {
        if(StickerButtons().Count==0) return;
        var c=Current();
        if(c==null || c.chat!=chat) return;
        var toggle=Desc(c.footer,"button").FirstOrDefault(PanelButton);
        if(toggle==null) return;
        try { Invoke(toggle); } catch(COMException) { /* The panel can detach while closing. */ }
        for(int i=0;i<20;i++) {
            Thread.Sleep(100);
            try { if(StickerButtons().Count==0) return; } catch(COMException) {}
        }
    }
    List<Sticker> OpenStickers(Chat c) {
        if(StickerButtons().Count==0) {
            var toggle=Desc(c.footer,"button").FirstOrDefault(PanelButton);
            if(toggle==null) throw Error("Open the normal message composer on the PC.");
            var known=new HashSet<string>(new[]{"button","tab"}.SelectMany(Controls));
            Invoke(toggle);
            bool chosen=false;
            Await(()=>{
                if(StickerButtons().Count>0) return true;
                // The panel reopens on the page used last, which can be emojis or GIFs.
                var page=chosen?null:new[]{"tab","button"}.SelectMany(r=>NewControls(r,known)).FirstOrDefault(e=>Is(Name(e),"Stickers","Sticker"));
                if(page!=null) {
                    chosen=true;
                    var select=page.GetCurrentPattern(10010) as IUIAutomationSelectionItemPattern;
                    if(select!=null) select.Select(); else Invoke(page);
                }
                return false;
            });
        }
        // The pictures in the panel load after its buttons.
        var list=new List<Sticker>();
        for(int i=0,last=-1;i<6;i++) {
            Thread.Sleep(500);
            list=ReadStickers();
            if(list.Count>0 && list.Count==last) return list;
            last=list.Count;
        }
        if(list.Count==0) throw Error("WhatsApp did not show any stickers. Try again.");
        return list;
    }
    List<Sticker> ReadStickers() {
        var list=new List<Sticker>();
        Point origin;
        using(var window=Capture(out origin)) foreach(var e in StickerButtons().Take(40)) {
            using(var part=Cut(window,origin,Area(e))) if(part!=null)
                list.Add(new Sticker{name=Name(e),print=Print(part),image=DataUrl(part,true),element=e});
        }
        return list;
    }
    object Stickers(string chat) {
        var c=Require(chat);
        try { return new {stickers=OpenStickers(c)}; }
        finally { CloseStickers(chat); }
    }
    // Which of these is the reviewed one? Only a clear answer counts: close to it, and nothing else nearly as close.
    static int Match(IList<Sticker> list, string name, string print) {
        var near=list.Select((s,i)=>new {i,far=s.name==name?Distance(s.print,print):255}).OrderBy(s=>s.far).Take(2).ToList();
        if(near.Count==0 || near[0].far>5 || (near.Count>1 && near[1].far<near[0].far+4)) return -1;
        return near[0].i;
    }
    // An animated sticker looks different at every moment: look again until the reviewed picture comes round.
    Element FindSticker(Chat c, string name, string print) {
        var list=OpenStickers(c);
        var wait=Stopwatch.StartNew();
        for(;;) {
            int index=Match(list,name,print);
            if(index>=0) return list[index].element;
            if(wait.ElapsedMilliseconds>9000) throw Error("This sticker could not be found again on the PC. Choose it once more.");
            Thread.Sleep(70);
            list=ReadStickers();
        }
    }
    Chat Reviewed(string key, string proof) {
        var c=proof.Length>0?Require(key):ConfirmRecipient(key);
        if(proof.Length>0) FindAnchor(c,proof);
        return c;
    }
    object SendStickerTo(string key, string name, string print, string grantId, string proof) {
        CheckGrant(grantId);
        var c=Reviewed(key,proof);
        if(!Empty(Editor(c))) throw Error("There is already a draft on the PC. Finish it first.");
        bool sent=false;
        try {
            var sticker=FindSticker(c,name,print);
            var final=Require(key,proof.Length==0);
            if(proof.Length>0) FindAnchor(final,proof);
            CheckGrant(grantId);
            Invoke(sticker);
            sent=true;
        } finally { if(sent) Thread.Sleep(400); try { CloseStickers(key); } catch(COMException) {} }
        return new {submitted=true};
    }

    // ---------- sending a picture ----------
    static string LinkFolder() {
        return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Albatross","whatsapp-windows");
    }
    // Re-encoded, so only the picture itself is handed over: no place, camera or other hidden details.
    static string SavePicture(string base64) {
        string file=Path.Combine(LinkFolder(),"send-"+Guid.NewGuid().ToString("N")+".jpg");
        try {
            using(var input=new MemoryStream(Convert.FromBase64String(base64)))
            using(var source=Image.FromStream(input)) {
                if(source.Width>8000 || source.Height>8000) throw Error("This picture is too large.");
                using(var clean=new Bitmap(source.Width,source.Height,PixelFormat.Format24bppRgb)) {
                    using(var g=Graphics.FromImage(clean)) { g.Clear(Color.White); g.DrawImage(source,new Rectangle(0,0,clean.Width,clean.Height)); }
                    using(var output=File.Create(file)) WriteJpeg(clean,output,92L);
                }
            }
        } catch(FormatException) { throw Error("This picture could not be read."); }
        catch(ArgumentException) { throw Error("This picture could not be read."); }
        return file;
    }
    static List<IntPtr> Dialogs(IntPtr owner) {
        var list=new List<IntPtr>();
        EnumWindows((handle,value)=>{
            var kind=new StringBuilder(32);
            if(IsWindowVisible(handle) && GetClassName(handle,kind,32)>0 && kind.ToString()=="#32770") {
                var above=GetWindow(handle,4);
                if(above!=IntPtr.Zero && GetAncestor(above,2)==owner) list.Add(handle);
            }
            return true;
        },IntPtr.Zero);
        return list;
    }
    // Windows' own "Open" window: put in the file's full path, check it, press Open.
    static void ChooseFile(IntPtr dialog, string file) {
        var edit=GetDlgItem(dialog,1148);
        for(var inner=edit;inner!=IntPtr.Zero;) {
            edit=inner;
            inner=FindWindowEx(edit,IntPtr.Zero,"ComboBox",null);
            if(inner==IntPtr.Zero) inner=FindWindowEx(edit,IntPtr.Zero,"Edit",null);
        }
        UIntPtr result;
        var typed=new StringBuilder(1024);
        if(edit!=IntPtr.Zero) for(int i=0;i<10;i++) {
            SendText(edit,0x000C,UIntPtr.Zero,file,3,1000,out result);
            GetText(edit,0x000D,(UIntPtr)1024,typed,3,1000,out result);
            if(typed.ToString()==file) {
                PostMessage(dialog,0x0111,(IntPtr)1,GetDlgItem(dialog,1));
                for(int n=0;n<40;n++) { if(!IsWindow(dialog) || !IsWindowVisible(dialog)) return; Thread.Sleep(100); }
                break;
            }
            Thread.Sleep(150);
        }
        PostMessage(dialog,0x0111,(IntPtr)2,IntPtr.Zero);
        throw Error("The picture could not be handed to WhatsApp. Nothing was sent.");
    }
    object SendPicture(string key, string base64, string grantId, string proof) {
        CheckGrant(grantId);
        var c=Reviewed(key,proof);
        if(!Empty(Editor(c))) throw Error("There is already a draft on the PC. Finish it first.");
        if(Dialogs(windowHandle).Count>0) throw Error("Close the open window in WhatsApp on the PC first.");
        string file=SavePicture(base64);
        try {
            var attach=Desc(c.footer,"button").FirstOrDefault(b=>Is(Name(b),"Attach","Anhängen"));
            var expand=attach==null?null:attach.GetCurrentPattern(10005) as IUIAutomationExpandCollapsePattern;
            if(expand==null) throw Error("WhatsApp's attach button was not found. Nothing was sent.");
            expand.Expand();
            Element item=null;
            Await(()=>{ item=Desc(doc,"menuitem").FirstOrDefault(e=>AttachPicture.IsMatch(Name(e))); return item!=null; });
            var before=Controls("button");
            Invoke(item);
            var dialog=IntPtr.Zero;
            Await(()=>{ dialog=Dialogs(windowHandle).FirstOrDefault(); return dialog!=IntPtr.Zero; });
            ChooseFile(dialog,file);
            try {
                Element send=null;
                Await(()=>{
                    var ready=NewControls("button",before).Where(b=>Is(Name(b),"Send","Senden") && b.CurrentIsEnabled!=0).ToList();
                    send=ready.Count==1?ready[0]:null;
                    return send!=null;
                });
                var now=Current();
                if(now!=null && now.name!=c.name) throw Error(Changed);
                CheckGrant(grantId);
                Invoke(send);
                string sending=Id(send);
                Await(()=>!Desc(doc,"button").Any(b=>Id(b)==sending));
            } catch(InvalidOperationException) { throw Error("The picture is open in WhatsApp on the PC, but sending it was not confirmed. Check it there."); }
            return new {submitted=true};
        } finally { try { File.Delete(file); } catch(IOException) {} }
    }
    static List<string> Keys(Dictionary<string,object> q) {
        object value;
        var list=q.TryGetValue("keys",out value) ? value as System.Collections.IEnumerable : null;
        return list==null || value is string ? new List<string>() : list.OfType<string>().Take(24).ToList();
    }
}
