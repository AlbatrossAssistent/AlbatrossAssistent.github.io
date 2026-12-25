using System;

internal sealed partial class WhatsAppBridge {
    static RowNode Node(string role,string name,params RowNode[] children) {
        var node=new RowNode(role,name,null);
        foreach(var child in children) { child.parent=node; node.children.Add(child); }
        return node;
    }
    static RowNode Text(string text) { return Node("description",text); }
    static RowNode Container(params RowNode[] children) { return Node("group","",children); }
    static void Check(RowNode row,string body,string time) {
        var message=ParseMessage(row);
        if(message==null || message.text!=body || message.time!=time) throw new Exception("Unexpected message or timestamp in fixture.");
    }
    static string Shade(int level) { return String.Concat(System.Linq.Enumerable.Repeat(level.ToString("x2"),432)); }
    static Sticker Look(int level) { return new Sticker{name="Send sticker",print=Shade(level)}; }
    static void CheckMedia() {
        if(MediaKind("Open picture")!="picture" || MediaKind("Foto öffnen")!="picture" || MediaKind("Sticker with no label")!="sticker" || MediaKind("Forward media")!=null)
            throw new Exception("A picture button was not recognized.");
        if(!SendSticker.IsMatch("Send sticker") || !SendSticker.IsMatch("Sticker senden") || SendSticker.IsMatch("Create sticker") || SendSticker.IsMatch("Send"))
            throw new Exception("A sticker button was not recognized.");
        var panel=new[]{Look(10),Look(60),Look(120)};
        if(Match(panel,"Send sticker",Shade(62))!=1) throw new Exception("The reviewed sticker was not found.");
        if(Match(panel,"Send sticker",Shade(90))!=-1) throw new Exception("A different sticker was accepted.");
        if(Match(panel,"Send other sticker",Shade(60))!=-1) throw new Exception("A sticker with another name was accepted.");
        if(Match(new[]{Look(60),Look(62)},"Send sticker",Shade(60))!=-1) throw new Exception("An unclear sticker was accepted.");
    }
    public static void CheckTimestamps() {
        Check(Container(Container(Text("At the station")),Container(Text("14:37"))),"At the station","14:37");
        Check(Container(Container(Text("09:15")),Container(Text("09:15"))),"09:15","09:15");
        Check(Container(Container(Text("12:30"))),"12:30","");
        Check(Container(Container(Text("Meet at 09:00"),Text("10:30")),Container(Text("11:45"))),"Meet at 09:00\n10:30","11:45");
        Check(Container(Container(Text("Ready")),Node("button","11:03 PM Read",Text("11:03 PM"),Node("img","Read"))),"Ready","11:03 PM");
        Check(Container(Node("button","Open photo",Node("img","Photo")),Container(Text("06.41 Uhr"))),"[Picture]","06.41 Uhr");
        Check(Container(Text("Address"),Node("time","08:42")),"Address","08:42");
        // Sent messages keep the read ticks next to the time.
        var ticks=Node("group","Read",Node("img","wds-ic-read"));
        Check(Container(Container(Text("On my way")),Container(Text("18:20"),ticks)),"On my way","18:20");
        Check(Container(Node("button","Open picture",Node("img","")),Container(Text("18:20"),ticks)),"[Picture]","18:20");
        Check(Container(Node("group","You:"),Container(Node("button","Sticker with no label",Node("img","Sticker with no label"))),Text("21:53"),Container(ticks)),"[Sticker]","21:53");
        Check(Container(Node("button","Bild öffnen",Node("img","")),Container(Text("Our boat")),Container(Text("18:20"),ticks)),"Our boat","18:20");
        if(ParseMessage(Container(Container(Node("img",""),Node("img",""))))!=null) throw new Exception("A loading placeholder produced a message.");
        CheckMedia();
        if(ParseMessage(Container(Container()))!=null) throw new Exception("Empty virtual row produced a message.");
    }
}
internal class TimestampTests {
    public static void Main() { WhatsAppBridge.CheckTimestamps(); }
}
