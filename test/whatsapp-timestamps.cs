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
    public static void CheckTimestamps() {
        Check(Container(Container(Text("At the station")),Container(Text("14:37"))),"At the station","14:37");
        Check(Container(Container(Text("09:15")),Container(Text("09:15"))),"09:15","09:15");
        Check(Container(Container(Text("12:30"))),"12:30","");
        Check(Container(Container(Text("Meet at 09:00"),Text("10:30")),Container(Text("11:45"))),"Meet at 09:00\n10:30","11:45");
        Check(Container(Container(Text("Ready")),Node("button","11:03 PM Read",Text("11:03 PM"),Node("img","Read"))),"Ready","11:03 PM");
        Check(Container(Node("button","Open photo",Node("img","Photo")),Container(Text("06.41 Uhr"))),"[Media or attachment]","06.41 Uhr");
        Check(Container(Text("Address"),Node("time","08:42")),"Address","08:42");
        if(ParseMessage(Container(Container()))!=null) throw new Exception("Empty virtual row produced a message.");
    }
}
internal class TimestampTests {
    public static void Main() { WhatsAppBridge.CheckTimestamps(); }
}
