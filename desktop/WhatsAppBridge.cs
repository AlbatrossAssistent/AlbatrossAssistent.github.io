using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using Albatross.Uia;
using Element = Albatross.Uia.IUIAutomationElement;

internal sealed class WhatsAppBridge {
    const string Family = "5319275A.WhatsAppDesktop_cv1g1gvanyjgm";
    const string Changed = "The conversation changed on the PC. Select it again.";
    static readonly IUIAutomation Ui = (IUIAutomation)new CUIAutomation8Class();
    static readonly IUIAutomationTreeWalker Walker = Ui.RawViewWalker;
    static readonly JavaScriptSerializer Json = new JavaScriptSerializer();
    static readonly Regex Info = new Regex(@"^(Contact info|Kontaktinfo|Kontaktinformationen)[: ]+(.+)$", RegexOptions.IgnoreCase);
    static readonly Regex Group = new Regex(@"^(Group info|Gruppeninfo|Gruppeninformationen)[: ]+(.+)$", RegexOptions.IgnoreCase);
    static readonly Regex Phone = new Regex(@"^\+[1-9][\d \u00a0()\u002d]{6,24}$");
    readonly Element doc;
    readonly string instance;
    readonly IntPtr windowHandle;

    [DllImport("kernel32.dll", CharSet=CharSet.Unicode)]
    static extern int GetPackageFamilyName(IntPtr process, ref uint length, StringBuilder name);

    WhatsAppBridge() {
        var windows = new List<Process>();
        foreach (var p in Process.GetProcessesByName("WhatsApp.Root")) {
            try {
                uint size = 256;
                var family = new StringBuilder((int)size);
                if (p.MainWindowHandle != IntPtr.Zero && GetPackageFamilyName(p.Handle, ref size, family) == 0 &&
                    family.ToString() == Family && p.SessionId == Process.GetCurrentProcess().SessionId) windows.Add(p);
            } catch (System.ComponentModel.Win32Exception) {}
        }
        if (windows.Count != 1) throw Error("Open WhatsApp for Windows in your signed-in Windows session.");
        var window = windows[0];
        instance = window.Id + "/" + window.StartTime.ToUniversalTime().Ticks;
        windowHandle = window.MainWindowHandle;
        var root = Ui.ElementFromHandle(windowHandle);
        doc = root.FindFirst(TreeScope.TreeScope_Descendants, Ui.CreatePropertyCondition(30003, 50030));
        if (doc == null) throw Error("Unlock the PC and open the chat list in WhatsApp for Windows.");
    }

    static Exception Error(string message) { return new InvalidOperationException(message); }
    static string Name(Element e) { return (e.CurrentName ?? "").Trim(); }
    static bool Role(Element e, string role) { return e.CurrentAriaRole == role; }
    static bool Is(string text, params string[] choices) {
        return choices.Any(v => String.Equals(text, v, StringComparison.OrdinalIgnoreCase));
    }
    static IEnumerable<Element> Children(Element parent) {
        for (var e = Walker.GetFirstChildElement(parent); e != null; e = Walker.GetNextSiblingElement(e)) yield return e;
    }
    // Chromium exposes some semantic containers exclusively in the raw accessibility view.
    static Element Find(Element parent, Func<Element,bool> match, Func<Element,bool> skip = null, int depth = 0) {
        if (parent == null || depth > 30) return null;
        if (match(parent)) return parent;
        if (skip != null && skip(parent)) return null;
        foreach (var child in Children(parent)) {
            var found = Find(child, match, skip, depth+1);
            if (found != null) return found;
        }
        return null;
    }
    static bool SkipRows(Element e) { return Role(e,"row") || Role(e,"grid"); }
    static List<Element> Desc(Element e, string role) {
        if (e == null) return new List<Element>();
        var all = e.FindAll(TreeScope.TreeScope_Descendants, Ui.CreatePropertyCondition(30101,role));
        return Enumerable.Range(0,all.Length).Select(i => all.GetElement(i)).ToList();
    }
    static string Id(Element e) { return String.Join(".", (int[])e.GetRuntimeId()); }
    string Key(params string[] parts) {
        using (var sha = SHA256.Create()) {
            return Convert.ToBase64String(sha.ComputeHash(Encoding.UTF8.GetBytes(Json.Serialize(new object[]{instance,parts}))));
        }
    }
    Element Grid() {
        var grid = Find(doc, e => Role(e,"grid") && Is(Name(e),"Chat list","Chatliste","Chat-Liste"), SkipRows);
        if (grid == null) throw Error("Open Chats in WhatsApp for Windows. This chat list could not be recognized.");
        return grid;
    }
    Element MainPanel() { return Find(doc,e => e.CurrentAutomationId=="main",SkipRows); }

    sealed class Entry {
        public string key, name;
        internal Element title;
    }
    List<Entry> Entries(Element grid) {
        var entries = new List<Entry>();
        foreach (var row in Desc(grid,"row").Take(250)) {
            var cells = Desc(row,"gridcell");
            if (cells.Count < 2) continue;
            var title = cells[1];
            var label = Find(title,e => Role(e,"description") && Name(e).Length>0);
            if (label == null) continue;
            string name = Name(label);
            entries.Add(new Entry{key=Key("row",Id(title),name),name=name,title=title});
        }
        return entries;
    }
    Element ProfileBanner() {
        return Find(doc,e => Role(e,"banner") && Desc(e,"heading").Any(h=>Is(Name(h),"Contact info","Kontaktinfo","Kontaktinformationen")),
            e=>SkipRows(e) || e.CurrentAutomationId=="main" || e.CurrentAutomationId=="side");
    }
    static void Invoke(Element button) {
        var invoke = button == null ? null : button.GetCurrentPattern(10000) as IUIAutomationInvokePattern;
        if (invoke == null || button.CurrentIsEnabled==0) throw Error("This WhatsApp control is unavailable.");
        invoke.Invoke();
    }
    static void Await(Func<bool> ready) {
        for (int i=0; i<24; i++) { if (ready()) return; Thread.Sleep(100); }
        throw Error("WhatsApp did not finish opening the requested view. Try again on the PC.");
    }
    void CloseProfile() {
        var banner = ProfileBanner();
        if (banner==null) return;
        Invoke(Desc(banner,"button").FirstOrDefault(e=>Is(Name(e),"Close","Schließen")));
        Await(()=>ProfileBanner()==null);
    }
    // The contact card starts with the photo, title and address. Ignore later controls, media and group members.
    static Element SoleChild(Element e) {
        var first=Walker.GetFirstChildElement(e);
        return first!=null && Walker.GetNextSiblingElement(first)==null ? first : null;
    }
    string ProfileAddress(string title) {
        var banner=ProfileBanner();
        if (banner==null) return "";
        var box=Walker.GetParentElement(banner);
        if (box==null) return "";
        var photo=Find(box,e=>Role(e,"button") && Is(Name(e),"View photo","Profile photo","Profile picture","Profilbild","Profilfoto","Foto ansehen","Profilbild ansehen"),
            e=>Role(e,"dialog") || Role(e,"row"));
        if (photo==null) return "";
        var fields=Children(Walker.GetParentElement(photo)).SkipWhile(e=>Ui.CompareElements(e,photo)==0).Skip(1)
            .TakeWhile(e=>!Role(e,"button") && !Role(e,"dialog")).ToList();
        if (fields.Count==0 || !Role(fields[0],"description") || Name(fields[0])!=title) return "";
        var numbers=new HashSet<string>();
        foreach (var field in fields.Skip(1)) {
            // An unlabelled direct text field is the secondary address on a contact card.
            // Never use a nested About, status, biography or user-supplied profile name.
            var line=Role(field,"group") ? SoleChild(field) : field;
            if (line==null || !Role(line,"description") || !Phone.IsMatch(Name(line))) continue;
            string number="+"+Regex.Replace(Name(line),@"\D","");
            if (number.Length>=8 && number.Length<=16) numbers.Add(number);
        }
        return numbers.Count==1 ? numbers.Single() : "";
    }
    sealed class Chat {
        public string name, address, chat;
        public bool identifiable;
        internal Element panel, header, composer, footer;
        internal bool direct;
    }
    Chat Current() {
        var panel=MainPanel();
        if (panel==null) return null;
        var header=Find(panel,e=>Role(e,"banner"),SkipRows);
        var contact=Desc(header,"button").FirstOrDefault(b=>Info.IsMatch(Name(b)) || Group.IsMatch(Name(b)));
        if (contact==null) return null;
        var footer=Find(panel,e=>Role(e,"contentinfo"),SkipRows);
        var composer=Desc(footer,"textbox").SingleOrDefault();
        var label=Name(contact);
        bool direct=Info.IsMatch(label);
        string title=(direct?Info:Group).Match(label).Groups[2].Value.Trim();
        var labels=Desc(header,"description").Select(Name).ToList();
        bool self=direct && labels.Any(n=>Is(n,"(You)","(Du)","(Sie)")) &&
            labels.Any(n=>Is(n,"Message yourself","Nachricht an dich selbst","Nachricht an dich"));
        string address=self ? (labels.Contains("(You)")?"Message yourself":"Nachricht an dich selbst") : direct ? ProfileAddress(title) : "";
        return new Chat{name=title,address=address,identifiable=address.Length>0,chat=Key("chat",Id(contact),
            composer==null?"":Id(composer),title,address),panel=panel,header=contact,composer=composer,footer=footer,direct=direct};
    }
    Chat Require(string key, bool verified=false) {
        var c=Current();
        if(c==null || c.chat!=key) throw Error(Changed);
        if(verified && !c.identifiable) throw Error("WhatsApp has not exposed a verified contact address. Select the chat again or use the linked Web tab.");
        return c;
    }
    object Open(string key) {
        var entries=Entries(Grid());
        var hit=entries.SingleOrDefault(e=>e.key==key);
        if(hit==null) throw Error("The chat list changed. Refresh and select the chat again.");
        if(entries.Count(e=>String.Equals(e.name,hit.name,StringComparison.OrdinalIgnoreCase))!=1)
            throw Error("Several chats share that name. Open the intended chat on the PC, then choose Check current recipient.");
        CloseProfile();
        var select=hit.title.GetCurrentPattern(10010) as IUIAutomationSelectionItemPattern;
        var action=hit.title.GetCurrentPattern(10018) as IUIAutomationLegacyIAccessiblePattern;
        if(select==null || action==null) throw Error("Open this conversation on the PC.");
        select.Select(); action.DoDefaultAction();
        Chat c=null;
        Await(()=>{c=Current();return c!=null && (c.name==hit.name ||
            Regex.Replace(c.name,@"\s+\((You|Du|Sie)\)$","",RegexOptions.IgnoreCase)==hit.name);});
        return CheckRecipient(c);
    }
    Chat CheckRecipient(Chat c) {
        if(c.direct && !c.identifiable && ProfileBanner()==null) {
            Invoke(c.header);
            Await(()=>ProfileBanner()!=null);
            // The profile card can load after its banner.
            for(int i=0;i<8;i++){c=Current(); if(c==null) throw Error(Changed); if(c.identifiable) break; Thread.Sleep(100);}
        }
        return c;
    }
    static void ReadText(Element e,List<string> output,int depth=0) {
        if(depth>20 || Role(e,"button") || Role(e,"img")) return;
        if(Role(e,"description")) { string t=Name(e); if(t.Length>0) output.Add(t); return; }
        foreach(var child in Children(e)) ReadText(child,output,depth+1);
    }
    object Read(string key,string before,bool verified) {
        var c=Require(key,verified);
        var rows=Desc(c.panel,"row");
        int end=rows.Count;
        if(before.Length>0) {
            end=rows.FindIndex(row=>Key("message",key,Id(row))==before);
            if(end<0) throw Error("Those messages have moved. Return to the latest messages.");
        }
        int start=Math.Max(0,end-35);
        var messages=new List<object>();
        foreach(var row in rows.Skip(start).Take(end-start)) {
            var parts=new List<string>();
            ReadText(row,parts);
            var sender=Find(row,e=>Role(e,"group") && Name(e).EndsWith(":"));
            var label=sender==null?"":Name(sender).TrimEnd(':');
            string text=parts.Count==0?"[Media or attachment]":String.Join("\n",parts);
            messages.Add(new {text=text.Substring(0,Math.Min(8000,text.Length)),
                label=label,mine=Is(label,"You","Du","Sie")});
        }
        Require(key,verified);
        return new {name=c.name,messages=messages,before=start>0?Key("message",key,Id(rows[start])):""};
    }
    object Scroll(string direction) {
        if(direction!="up" && direction!="down") throw Error("Invalid scroll direction.");
        var grid=Grid();
        for(var e=grid;e!=null;e=Walker.GetParentElement(e)) {
            var scroll=e.GetCurrentPattern(10004) as IUIAutomationScrollPattern;
            if(scroll!=null && scroll.CurrentVerticallyScrollable!=0) {
                scroll.Scroll(ScrollAmount.ScrollAmount_NoAmount,direction=="up"?ScrollAmount.ScrollAmount_LargeDecrement:ScrollAmount.ScrollAmount_LargeIncrement);
                return new {};
            }
            if(e.CurrentAutomationId=="side") break;
        }
        var rows=Desc(grid,"row");
        var end=direction=="up"?rows.FirstOrDefault():rows.LastOrDefault();
        var item=end==null?null:end.GetCurrentPattern(10017) as IUIAutomationScrollItemPattern;
        if(item==null) throw Error("Scroll the chat list on the PC.");
        item.ScrollIntoView();
        return new {};
    }

    static IUIAutomationValuePattern Editor(Chat c) {
        if(c.composer==null || !Regex.IsMatch(Name(c.composer),@"^(Type a message|Nachricht (eingeben|an)|Schreibe eine Nachricht)",RegexOptions.IgnoreCase))
            throw Error("Open the normal message composer on the PC.");
        var value=c.composer.GetCurrentPattern(10002) as IUIAutomationValuePattern;
        if(value==null || value.CurrentIsReadOnly!=0) throw Error("This WhatsApp composer does not support entering a reply.");
        if(Desc(c.footer,"button").Any(b=>Regex.IsMatch(Name(b),@"^(cancel|abbrechen|close|schließen)(\b|$)",RegexOptions.IgnoreCase)))
            throw Error("Finish the reply or edit already open on the PC.");
        return value;
    }
    static string Value(IUIAutomationValuePattern value) { return (value.CurrentValue??"").Replace("\r\n","\n"); }
    [StructLayout(LayoutKind.Sequential)]
    struct GuiThreadInfo {
        public int size, flags;
        public IntPtr active, focus, capture, menu, move, caret;
        public int left, top, right, bottom;
    }
    [DllImport("user32.dll")] static extern bool GetGUIThreadInfo(uint thread, ref GuiThreadInfo info);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr handle, IntPtr unused);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr handle, uint flag);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern IntPtr SendMessageTimeout(IntPtr handle,uint message,UIntPtr value,IntPtr flags,uint options,uint timeout,out UIntPtr result);

    IntPtr EditorHandle(Element editor) {
        var info=new GuiThreadInfo();
        info.size=Marshal.SizeOf(info);
        if (!GetGUIThreadInfo(GetWindowThreadProcessId(windowHandle,IntPtr.Zero),ref info) ||
            info.focus==IntPtr.Zero || GetAncestor(info.focus,2)!=windowHandle || editor.CurrentHasKeyboardFocus==0)
            throw Error("The composer lost focus. Check the draft on the PC.");
        return info.focus;
    }
    static bool Empty(IUIAutomationValuePattern value) {
        string text=Value(value);
        return text=="" || text=="\n";
    }
    // Some WebView2 builds advertise SetValue but discard the edit. Target printable WM_CHAR
    // input to the verified window's own focused child. Never synthesize Enter or a global key.
    void Fill(Chat c,IUIAutomationValuePattern value,string text) {
        if(text.Any(Char.IsControl)) {
            value.SetValue(text);
            for (int i=0;i<15;i++) { if(Value(value)==text) return; Thread.Sleep(80); }
            throw Error("This Windows composer could not enter that reply. Check the draft on the PC and use a single line.");
        }
        c.composer.SetFocus();
        IntPtr handle=EditorHandle(c.composer);
        foreach(char ch in text) {
            UIntPtr result;
            if(EditorHandle(c.composer)!=handle || SendMessageTimeout(handle,0x0102,(UIntPtr)ch,(IntPtr)1,3,200,out result)==IntPtr.Zero)
                throw Error("Typing stopped. Check the draft on the PC.");
        }
    }
    static void CheckGrant(string id) {
        Guid parsed;
        if(!Guid.TryParseExact(id,"D",out parsed)) throw Error("The Windows link expired.");
        string file=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Albatross","whatsapp-windows","offer.json");
        try {
            var offer=Json.Deserialize<Dictionary<string,object>>(File.ReadAllText(file));
            if(Object.Equals(offer["id"],id)) return;
        } catch(IOException) {} catch(KeyNotFoundException) {}
        throw Error("The Windows WhatsApp link was disconnected. Check the draft on the PC.");
    }
    Chat ConfirmRecipient(string key) {
        var c=Require(key,true);
        if(c.address.StartsWith("+")) {
            CloseProfile();
            var active=Current();
            if(active==null || Ui.CompareElements(active.header,c.header)==0 || active.name!=c.name) throw Error(Changed);
            CheckRecipient(active);
            c=Require(key,true);
        }
        return c;
    }
    object Send(string key,string text,string grantId) {
        if(String.IsNullOrWhiteSpace(text) || text.Length>4000) throw Error("Invalid reply.");
        CheckGrant(grantId);
        var c=ConfirmRecipient(key);
        var value=Editor(c);
        if(!Empty(value)) throw Error("There is already a draft on the PC. Finish it first.");
        Fill(c,value,text);
        Await(()=>Value(value)==text);
        // Keep a draft visible on failures. Only invoke the button that belongs to this conversation.
        Element send=null;
        Await(()=>{var current=Require(key,true); send=Desc(current.footer,"button").FirstOrDefault(b=>Is(Name(b),"Send","Send message","Senden","Nachricht senden")); return send!=null;});
        var final=Require(key,true);
        if(Value(Editor(final))!=text || Ui.CompareElements(c.composer,final.composer)==0) throw Error("The draft changed on the PC. Review it there.");
        var button=Desc(final.footer,"button").FirstOrDefault(b=>Ui.CompareElements(b,send)!=0);
        CheckGrant(grantId);
        Invoke(button);
        return new {submitted=true};
    }
    string Field(Dictionary<string,object> q,string key) { object v; return q.TryGetValue(key,out v)?v as string??"":""; }
    object Run(Dictionary<string,object> q) {
        string key=Field(q,"chat");
        switch(Field(q,"action")) {
            case "probe": Grid(); return new {instance=instance};
            case "list": return new {chats=Entries(Grid()),current=Current(),instance=instance};
            case "open": return Open(Field(q,"key"));
            case "verify": return CheckRecipient(Require(key));
            case "scroll": return Scroll(Field(q,"direction"));
            case "read": case "earlier": return Read(key,Field(q,"before"),q.ContainsKey("verified") && Object.Equals(q["verified"],true));
            case "prepare": var c=Require(key,true); if(!Empty(Editor(c))) throw Error("Finish the draft already on the PC first."); return c;
            case "send": return Send(key,Field(q,"text"),Field(q,"grantId"));
            default: throw Error("Unknown Windows WhatsApp operation.");
        }
    }
    [MTAThread]
    public static void Main() {
        Console.InputEncoding=new UTF8Encoding(false);
        Console.OutputEncoding=new UTF8Encoding(false);
        try {
            var q=Json.Deserialize<Dictionary<string,object>>(Console.In.ReadToEnd());
            var app=new WhatsAppBridge();
            object expected;
            if(q.TryGetValue("instance",out expected) && !Object.Equals(expected,app.instance)) throw Error("WhatsApp restarted. Pair the Windows app again.");
            Console.Write(Json.Serialize(new {value=app.Run(q)}));
        } catch(Exception e) {
            string message=e is InvalidOperationException ? e.Message : "WhatsApp changed or is unavailable. Reopen Chats on the PC and try again.";
            Console.Write(Json.Serialize(new {error=message}));
        }
    }
}
