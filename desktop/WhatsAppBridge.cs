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

internal sealed partial class WhatsAppBridge {
    const string Family = "5319275A.WhatsAppDesktop_cv1g1gvanyjgm";
    const string Changed = "The conversation changed on the PC. Select it again.";
    static readonly IUIAutomation Ui = (IUIAutomation)new CUIAutomation8Class();
    static readonly IUIAutomationTreeWalker Walker = Ui.RawViewWalker;
    static readonly JavaScriptSerializer Json = new JavaScriptSerializer{MaxJsonLength=32*1024*1024};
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
    static string Title(string text) {
        return Regex.Replace(Regex.Replace(text??"", @"[\u200e\u200f\u2066-\u2069]", ""), @"\s+", " ").Trim().Normalize();
    }
    static bool MatchesTitle(string header,string row) {
        return Title(header)==Title(row) || Title(Regex.Replace(header,@"\s+\((You|Du|Sie)\)$","",RegexOptions.IgnoreCase))==Title(row);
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
        var visible=doc.FindFirst(TreeScope.TreeScope_Descendants,Ui.CreatePropertyCondition(30101,"grid"));
        if(visible!=null && Is(Name(visible),"Chat list","Chatliste","Chat-Liste")) return visible;
        var grid = Find(doc, e => Role(e,"grid") && Is(Name(e),"Chat list","Chatliste","Chat-Liste"), SkipRows);
        if (grid == null) throw Error("Open Chats in WhatsApp for Windows. This chat list could not be recognized.");
        return grid;
    }
    Element MainPanel() {
        foreach(var footer in Desc(doc,"contentinfo")) {
            for(var p=Walker.GetParentElement(footer);p!=null;p=Walker.GetParentElement(p)) {
                if(p.CurrentAutomationId=="main") return p;
                if(Role(p,"document")) break;
            }
        }
        return Find(doc,e=>e.CurrentAutomationId=="main",SkipRows);
    }
    // Read role and name for a row in one UI Automation request. Children and properties
    // are then available locally even if WhatsApp redraws a control during the read.
    static IUIAutomationCacheRequest RowCache() {
        var cache=Ui.CreateCacheRequest();
        cache.TreeScope=TreeScope.TreeScope_Subtree;
        cache.TreeFilter=Ui.RawViewCondition;
        cache.AddProperty(30101); // AriaRole
        cache.AddProperty(30005); // Name
        return cache;
    }
    sealed class RowNode {
        public Element element;
        public string role,name;
        public RowNode parent;
        public readonly List<RowNode> children=new List<RowNode>();
        public RowNode(string ariaRole,string accessibleName,RowNode parentNode) {
            role=ariaRole??""; name=(accessibleName??"").Trim(); parent=parentNode;
        }
        public RowNode(Element cached,RowNode parentNode=null):this(cached.CachedAriaRole,cached.CachedName,parentNode) {
            element=cached;
            var kids=cached.GetCachedChildren();
            if(kids!=null) for(int i=0;i<kids.Length;i++) children.Add(new RowNode(kids.GetElement(i),this));
        }
        public IEnumerable<RowNode> Nodes() {
            yield return this;
            foreach(var child in children) foreach(var n in child.Nodes()) yield return n;
        }
    }

    sealed class Entry {
        public string key, name;
        internal Element title;
    }
    List<Entry> Entries(Element grid) {
        var entries = new List<Entry>();
        var rows=grid.FindAllBuildCache(TreeScope.TreeScope_Descendants,Ui.CreatePropertyCondition(30101,"row"),RowCache());
        for(int i=0;i<Math.Min(250,rows.Length);i++) {
            var row=new RowNode(rows.GetElement(i));
            foreach(var cell in row.Nodes().Where(n=>n.role=="gridcell")) {
                if(cell.Nodes().Skip(1).Any(n=>n.role=="gridcell")) continue;
                var label=cell.Nodes().FirstOrDefault(n=>n.role=="description" && n.name.Length>0);
                if(label==null) continue;
                entries.Add(new Entry{key=Key("row",Id(cell.element),label.name),name=label.name,title=cell.element});
                break;
            }
        }
        return entries;
    }
    Element ProfileBanner() {
        foreach(var heading in Desc(doc,"heading")) {
            if(!Is(Name(heading),"Contact info","Kontaktinfo","Kontaktinformationen")) continue;
            Element banner=null;
            for(var p=Walker.GetParentElement(heading);p!=null;p=Walker.GetParentElement(p)) {
                if(SkipRows(p) || p.CurrentAutomationId=="main" || p.CurrentAutomationId=="side") break;
                if(banner==null && Role(p,"banner")) banner=p;
                if(Role(p,"document")) { if(banner!=null) return banner; break; }
            }
        }
        return null;
    }
    static void Invoke(Element button) {
        var invoke = button == null ? null : button.GetCurrentPattern(10000) as IUIAutomationInvokePattern;
        if (invoke == null || button.CurrentIsEnabled==0) throw Error("This WhatsApp control is unavailable.");
        invoke.Invoke();
    }
    static void Await(Func<bool> ready) {
        var wait=Stopwatch.StartNew();
        do {
            try { if(ready()) return; }
            catch(COMException) { /* WhatsApp can replace an accessibility node during this observation. */ }
            Thread.Sleep(100);
        } while(wait.ElapsedMilliseconds<4500);
        throw Error("WhatsApp did not finish opening the requested view. Try again on the PC.");
    }
    void CloseProfile() {
        var banner = ProfileBanner();
        if (banner==null) return;
        try { Invoke(Desc(banner,"button").FirstOrDefault(e=>Is(Name(e),"Close","Schließen"))); }
        catch(COMException) { /* A closed panel can detach before Invoke returns. */ }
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
        // Newer layouts wrap only the photo button. The title and address are siblings of that wrapper.
        var photoField=photo;
        for(int i=0;i<3 && Walker.GetNextSiblingElement(photoField)==null;i++) {
            var parent=Walker.GetParentElement(photoField);
            if(parent==null || !Role(parent,"group") || SoleChild(parent)==null) return "";
            photoField=parent;
        }
        var fields=new List<Element>();
        for(var next=Walker.GetNextSiblingElement(photoField);next!=null && !Role(next,"button") && !Role(next,"dialog");next=Walker.GetNextSiblingElement(next))
            fields.Add(next);
        if (fields.Count==0 || !Role(fields[0],"description") || Title(Name(fields[0]))!=Title(title)) return "";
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
        public string name, address, chat, view;
        public bool identifiable;
        internal Element panel, header, composer, footer;
        public bool direct;
    }
    Chat Current() {
        var panel=MainPanel();
        if (panel==null) return null;
        var header=Find(panel,e=>Role(e,"banner"),SkipRows);
        var contact=Desc(header,"button").FirstOrDefault(b=>Info.IsMatch(Name(b)) || Group.IsMatch(Name(b)));
        if (contact==null) return null;
        var footer=panel.FindFirst(TreeScope.TreeScope_Descendants,Ui.CreatePropertyCondition(30101,"contentinfo")) ?? Find(panel,e=>Role(e,"contentinfo"),SkipRows);
        var composer=Desc(footer,"textbox").SingleOrDefault();
        var label=Name(contact);
        bool direct=Info.IsMatch(label);
        string title=(direct?Info:Group).Match(label).Groups[2].Value.Trim();
        var labels=Desc(header,"description").Select(Name).ToList();
        bool self=direct && labels.Any(n=>Is(n,"(You)","(Du)","(Sie)")) &&
            labels.Any(n=>Is(n,"Message yourself","Nachricht an dich selbst","Nachricht an dich"));
        string address=self ? (labels.Contains("(You)")?"Message yourself":"Nachricht an dich selbst") : direct ? ProfileAddress(title) : "";
        string view=Key("view",Id(contact),composer==null?"":Id(composer),title);
        return new Chat{name=title,address=address,identifiable=address.Length>0,view=view,
            chat=Key("chat",Id(contact),composer==null?"":Id(composer),title,address),panel=panel,header=contact,composer=composer,footer=footer,direct=direct};
    }
    Chat Require(string key, bool verified=false) {
        var c=Current();
        if(c==null || c.chat!=key) throw Error(Changed);
        if(verified && !c.identifiable) throw Error("WhatsApp has not exposed a verified contact address. Select the chat again or use the linked Web tab.");
        return c;
    }
    object Open(string key,bool withHistory) {
        var entries=Entries(Grid());
        var hit=entries.SingleOrDefault(e=>e.key==key);
        if(hit==null) throw Error("The chat list changed. Refresh and select the chat again.");
        var before=Current();
        bool unique=entries.Count(e=>MatchesTitle(e.name,hit.name))==1;
        if(unique && before!=null && MatchesTitle(before.name,hit.name)) return OpenResult(before,withHistory,null);
        var previousRows=withHistory && before!=null ? new HashSet<string>(Desc(before.panel,"row").Select(Id)) : null;
        if(ProfileBanner()!=null) {
            CloseProfile();
            hit=Entries(Grid()).FirstOrDefault(e=>e.key==key);
            if(hit==null) throw Error("The chat list changed. Refresh and select the chat again.");
        }
        var action=hit.title.GetCurrentPattern(10000) as IUIAutomationInvokePattern;
        var legacy=hit.title.GetCurrentPattern(10018) as IUIAutomationLegacyIAccessiblePattern;
        var select=hit.title.GetCurrentPattern(10010) as IUIAutomationSelectionItemPattern;
        if(action==null && select==null && legacy==null) throw Error("WhatsApp could not activate this chat row.");
        try {
            if(action!=null) action.Invoke();
            else {
                if(select!=null) select.Select();
                if(legacy!=null) legacy.DoDefaultAction();
            }
        } catch(COMException) {
            // Selection can already have opened the thread and detached the original control.
            // Observe the destination before deciding whether activation failed.
        }
        Chat c=null;
        Await(()=>{
            c=Current();
            return c!=null && MatchesTitle(c.name,hit.name) && (unique || before==null || before.view!=c.view);
        });
        return OpenResult(c,withHistory,previousRows);
    }
    object OpenResult(Chat c,bool withHistory,HashSet<string> previousRows) {
        if(!withHistory) return c;
        return new {current=c,history=Read(c,"",false,previousRows)};
    }
    Chat CheckRecipient(Chat c) {
        if(!c.direct || c.identifiable || ProfileBanner()!=null) return c;
        try {
            Invoke(c.header);
            Await(()=>ProfileBanner()!=null);
        } catch(COMException) { /* Check the same conversation after a card redraw. */ }
        catch(InvalidOperationException) {
            var unchanged=Current();
            if(unchanged==null || unchanged.view!=c.view) throw Error(Changed);
            return unchanged;
        }
        for(int i=0;i<9;i++) {
            var current=Current();
            if(current==null || current.view!=c.view) throw Error(Changed);
            if(current.identifiable || i==8) return current;
            Thread.Sleep(100);
        }
        return c;
    }
    static readonly Regex ClockText=new Regex(@"^(?:[01]?\d|2[0-3])[:.][0-5]\d(?::[0-5]\d)?(?:\s*(?:[ap]\.?\s*m\.?|Uhr))?$",RegexOptions.IgnoreCase);
    static bool IsClock(string name) { return ClockText.IsMatch(Title(name)); }
    static bool InsideControl(RowNode n) {
        for(var p=n.parent;p!=null;p=p.parent) if(p.role=="button" || p.role=="img") return true;
        return false;
    }
    static bool IsTimestamp(RowNode n) {
        if(!IsClock(n.name)) return false;
        for(var p=n;p!=null;p=p.parent) {
            if(p.role=="time") return true;
            if(p.role=="button") return Title(p.name).Contains(Title(n.name));
        }
        // Often a separate, unlabelled group after the body or attachment holds the time, alone or next to the read ticks.
        // A sticker has its time right beside it. A clock in a paragraph, or the only text in the message, can be the user's actual words.
        var group=n.parent;
        if(group==null || group.role!="group") return false;
        Func<RowNode,bool> words=other=>other.Nodes().Any(child=>child.role=="description" && child.name.Length>0);
        Func<RowNode,bool> content=other=>other.Nodes().Any(child=>child.role=="img" || child.role=="button" || (child.role=="description" && child.name.Length>0));
        if(group.children.Any(other=>other!=n && words(other))) return false;
        if(group.children.TakeWhile(other=>other!=n).Any(other=>other.Nodes().Any(child=>child.role=="button" && MediaKind(child.name)!=null))) return true;
        return group.parent!=null && group.parent.children.TakeWhile(other=>other!=group).Any(content);
    }
    sealed class Message {
        public string text,label,time;
        public bool mine, only;
        public List<Media> media;
        internal bool hasText;
    }
    static Message ParseMessage(RowNode row) {
        var nodes=row.Nodes().ToList();
        var leaves=nodes.Where(n=>(n.role=="description" || (n.role=="time" && n.children.Count==0)) && n.name.Length>0).ToList();
        var lastBody=leaves.LastOrDefault(n=>!InsideControl(n));
        var stamp=leaves.LastOrDefault(n=>(InsideControl(n) || n==lastBody || n.role=="time") && IsTimestamp(n));
        var body=leaves.Where(n=>n!=stamp && !InsideControl(n) && n.role!="time").Select(n=>n.name);
        string text=String.Join("\n",body);
        bool hasText=text.Length!=0;
        if(!hasText) {
            // Grey placeholders while WhatsApp loads older messages: pictures without a name, button or time.
            if(!nodes.Any(n=>n.role=="button" || n.role=="time" || (n.role=="img" && n.name.Length>0)) && stamp==null) return null;
            var kinds=nodes.Where(n=>n.role=="button").Select(n=>MediaKind(n.name)).Where(k=>k!=null).ToList();
            text=kinds.Contains("picture") ? "[Picture]" : kinds.Contains("sticker") ? "[Sticker]" : "[Media or attachment]";
        }
        var sender=nodes.FirstOrDefault(n=>n.role=="group" && n.name.EndsWith(":"));
        var label=sender==null?"":sender.name.TrimEnd(':');
        return new Message{text=text,hasText=hasText,only=!hasText,time=stamp==null?"":stamp.name,label=label,mine=Is(label,"You","Du","Sie")};
    }
    object Read(Chat c,string before,bool verified,HashSet<string> previousRows=null) {
        var rows=Desc(c.panel,"row");
        // A newly selected header can appear before WhatsApp replaces the previous conversation’s timeline.
        if(previousRows!=null && previousRows.Count!=0) rows.RemoveAll(row=>previousRows.Contains(Id(row)));
        int end=rows.Count;
        if(before.Length>0) {
            end=rows.FindIndex(row=>Key("message",c.chat,Id(row))==before);
            if(end<0) throw Error("Those messages have moved. Return to the latest messages.");
        }
        int start=Math.Max(0,end-35);
        var cache=RowCache();
        var messages=new List<Message>();
        foreach(var row in rows.Skip(start).Take(end-start)) {
            var node=new RowNode(row.BuildUpdatedCache(cache));
            var message=ParseMessage(node);
            if(message==null) continue;
            message.media=MediaIn(c,row,node);
            if(message.text.Length>8000) message.text=message.text.Substring(0,8000);
            messages.Add(message);
        }
        Require(c.chat,verified);
        return new {name=c.name,messages=messages,before=start>0?Key("message",c.chat,Id(rows[start])):""};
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
    sealed class MessageAnchor {
        public string proof, context;
    }
    MessageAnchor FindAnchor(Chat c,string expected) {
        var match=Entries(Grid()).Where(e=>MatchesTitle(c.name,e.name)).Take(2).ToList();
        if(match.Count!=1) throw Error("WhatsApp could not distinguish this recipient. Check the contact details on the PC.");
        var rows=Desc(c.panel,"row");
        var cache=RowCache();
        foreach(var row in rows.AsEnumerable().Reverse().Take(35)) {
            var message=ParseMessage(new RowNode(row.BuildUpdatedCache(cache)));
            if(message==null || !message.hasText) continue;
            var excerpt=message.text;
            string proof=Key("reviewed message",c.view,match[0].key,Id(row),Json.Serialize(message));
            if(expected==null || expected==proof)
                return new MessageAnchor{proof=proof,context=excerpt.Length>180?excerpt.Substring(0,177)+"…":excerpt};
        }
        throw Error(expected==null?"WhatsApp needs a contact number or a visible text message to confirm this recipient.":"The reviewed conversation changed. Review the reply again.");
    }
    object Prepare(string key,bool reviewContext) {
        var c=Require(key);
        if(!Empty(Editor(c))) throw Error("Finish the draft already on the PC first.");
        if(c.identifiable) return c;
        if(!reviewContext) throw Error("Check the recipient before reviewing this reply.");
        var anchor=FindAnchor(c,null);
        Require(key);
        return new {c.chat,c.name,c.address,c.identifiable,anchor.proof,anchor.context};
    }
    object Send(string key,string text,string grantId,string proof) {
        if(String.IsNullOrWhiteSpace(text) || text.Length>4000) throw Error("Invalid reply.");
        CheckGrant(grantId);
        bool pinned=proof.Length>0;
        var c=pinned?Require(key):ConfirmRecipient(key);
        if(pinned) FindAnchor(c,proof);
        var value=Editor(c);
        if(!Empty(value)) throw Error("There is already a draft on the PC. Finish it first.");
        Fill(c,value,text);
        Await(()=>Value(value)==text);
        // Keep a draft visible on failures. Only invoke the button that belongs to this conversation.
        Element send=null;
        Await(()=>{var current=Require(key,!pinned); send=Desc(current.footer,"button").FirstOrDefault(b=>Is(Name(b),"Send","Send message","Senden","Nachricht senden")); return send!=null;});
        var final=Require(key,!pinned);
        if(pinned) FindAnchor(final,proof);
        if(Value(Editor(final))!=text || Ui.CompareElements(c.composer,final.composer)==0) throw Error("The draft changed on the PC. Review it there.");
        var button=Desc(final.footer,"button").FirstOrDefault(b=>Ui.CompareElements(b,send)!=0);
        CheckGrant(grantId);
        Invoke(button);
        return new {submitted=true};
    }
    string Field(Dictionary<string,object> q,string key) { object v; return q.TryGetValue(key,out v)?v as string??"":""; }
    static bool Flag(Dictionary<string,object> q,string key) { object v; return q.TryGetValue(key,out v) && Object.Equals(v,true); }
    object Run(Dictionary<string,object> q) {
        string key=Field(q,"chat");
        switch(Field(q,"action")) {
            case "probe": Grid(); return new {instance=instance};
            case "list": return new {chats=Entries(Grid()),current=Current(),instance=instance};
            case "inbox": {
                var chats=Entries(Grid());
                var current=Current();
                var history=current!=null && Flag(q,"withHistory") && current.view!=Field(q,"skipView") ? Read(current,"",false) : null;
                return new {linked=true,chats,current,history};
            }
            case "open": return Open(Field(q,"key"),Flag(q,"withHistory"));
            case "verify": return CheckRecipient(Require(key));
            case "scroll": return Scroll(Field(q,"direction"));
            case "read": case "earlier": { bool verified=Flag(q,"verified"); return Read(Require(key,verified),Field(q,"before"),verified); }
            case "prepare": return Prepare(key,q.ContainsKey("reviewContext") && Object.Equals(q["reviewContext"],true));
            case "pictures": return Pictures(key,Keys(q),Flag(q,"show"));
            case "photo": return Photo(key,Field(q,"key"));
            case "stickers": return Stickers(key);
            case "sendpicture": return SendPicture(key,Field(q,"image"),Field(q,"grantId"),Field(q,"proof"));
            case "sendsticker": return SendStickerTo(key,Field(q,"name"),Field(q,"print"),Field(q,"grantId"),Field(q,"proof"));
            case "send": return Send(key,Field(q,"text"),Field(q,"grantId"),Field(q,"proof"));
            default: throw Error("Unknown Windows WhatsApp operation.");
        }
    }
    [MTAThread]
    public static void Main() {
        SetProcessDPIAware(); // positions and the captured window in the same pixels
        Console.InputEncoding=new UTF8Encoding(false);
        Console.OutputEncoding=new UTF8Encoding(false);
        try {
            var q=Json.Deserialize<Dictionary<string,object>>(Console.In.ReadToEnd());
            var app=new WhatsAppBridge();
            object expected;
            if(q.TryGetValue("instance",out expected) && !Object.Equals(expected,app.instance)) {
                if(app.Field(q,"action")=="inbox") { Console.Write(Json.Serialize(new {value=new {linked=false}})); return; }
                throw Error("WhatsApp restarted. Pair the Windows app again.");
            }
            Console.Write(Json.Serialize(new {value=app.Run(q)}));
        } catch(Exception e) {
            string message=e is InvalidOperationException ? e.Message : "WhatsApp changed or is unavailable. Reopen Chats on the PC and try again.";
            Console.Write(Json.Serialize(new {error=message}));
        }
    }
}
