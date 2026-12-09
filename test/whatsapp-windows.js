const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const {connector,offer,revoke} = require("../host/whatsapp-windows");

function fixture(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"albatross-wa-link-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  let selected="one", instance="process-1", offset=0, verified=true, proof="";
  const sent=[], calls=[];
  const native=async q=>{
    calls.push(q);
    if(q.action==="inbox") return q.instance===instance ?
      {linked:true,chats:[],current:{chat:selected},history:q.withHistory && q.skipView!==selected?{messages:[],before:""}:null} : {linked:false};
    if(q.action==="open" && q.withHistory) return {current:{chat:selected},history:{messages:[],before:""}};
    if(q.instance && instance!==q.instance) throw Error("WhatsApp restarted.");
    if(q.action==="probe") return {instance};
    if(q.chat!==selected) throw Error("Conversation changed.");
    if(q.action==="prepare" && q.reviewContext && proof) return {chat:selected,name:"Hiking",identifiable:false,proof,context:"Meet at the trailhead"};
    if(q.action==="send" && !verified && (!proof || q.proof!==proof)) throw Error("The reviewed conversation changed.");
    if(q.action==="send") { sent.push({chat:selected,text:q.text});return {submitted:true}; }
    return {chat:selected,name:"Alex",address:selected==="one"?"+12025550110":"+12025550111",identifiable:verified};
  };
  const request=connector(dir,native,()=>Date.now()+offset);
  const act=(action,data={},user="owner")=>request(user,{action,...data});
  return {act,dir,sent,calls,link:()=>act("link",{code:offer(dir)}),select:key=>{selected=key;},
    advance:ms=>{offset+=ms;},restart:()=>{instance="process-2";},unverify:()=>{verified=false;},anchor:value=>{proof=value;}};
}
test("inbox and chat opening return requested history in one native call, scoped to the paired instance",async t=>{
  const f=fixture(t);
  await f.link();
  f.calls.length=0;
  assert.deepEqual(await f.act("status",{inbox:true,withHistory:true},"other"),{linked:false});
  assert.equal(f.calls.length,0);
  const inbox=await f.act("status",{inbox:true,withHistory:true});
  assert.ok(inbox.history);
  assert.deepEqual(f.calls.map(q=>q.action),["inbox"]);
  assert.equal(f.calls[0].instance,"process-1");
  assert.equal((await f.act("status",{inbox:true})).history,null);
  assert.equal((await f.act("status",{inbox:true,withHistory:true,skipView:"one"})).history,null);
  const opened=await f.act("open",{key:"row",withHistory:true});
  assert.ok(opened.history);
  assert.equal(f.calls.at(-1).action,"open");
  f.restart();
  assert.deepEqual(await f.act("status",{inbox:true,withHistory:true}),{linked:false});
});

const interop=path.join(__dirname,"../desktop/bundle/host/native/Albatross.Uia.dll");
test("Windows message rows separate timestamps and preserve time-only replies",{
  skip: process.platform!=="win32" || !fs.existsSync(interop) ? "Requires a prepared Windows bundle" : false
},t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"albatross-wa-timestamp-test-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const {execFileSync}=require("node:child_process");
  const compiler=path.join(process.env.SystemRoot,"Microsoft.NET/Framework64/v4.0.30319/csc.exe");
  fs.copyFileSync(interop,path.join(dir,"Albatross.Uia.dll"));
  execFileSync(compiler,["/nologo","/platform:x64","/main:TimestampTests","/out:Rows.exe","/r:Albatross.Uia.dll","/r:System.Web.Extensions.dll",
    path.join(__dirname,"../desktop/WhatsAppBridge.cs"),path.join(__dirname,"whatsapp-timestamps.cs")],{cwd:dir,windowsHide:true,stdio:"inherit"});
  execFileSync(path.join(dir,"Rows.exe"),[],{cwd:dir,windowsHide:true});
});

test("a local code is required, expires, and grants exactly one account",async t=>{
  const f=fixture(t);
  await assert.rejects(f.act("link",{code:"12345"}),/expired/);
  const code=offer(f.dir); f.advance(300001);
  await assert.rejects(f.act("link",{code}),/expired/);
  const g=fixture(t); await g.link();
  assert.equal((await g.act("status")).linked,true);
  assert.equal((await g.act("status",{},"someone-else")).linked,false);
  await assert.rejects(g.act("disconnect",{},"someone-else"),/Link your own/);
  await assert.rejects(g.act("link",{code},"someone-else"),/invalid/);
  revoke(g.dir); assert.equal((await g.act("status")).linked,false);
});
test("two host processes cannot claim the same local code",async t=>{
  const f=fixture(t), code=offer(f.dir);
  const second=connector(f.dir,async()=>({instance:"process-1"}));
  const results=await Promise.allSettled([f.act("link",{code}),second("second",{action:"link",code})]);
  assert.equal(results.filter(r=>r.status==="fulfilled").length,1);
  const firstLinked=(await f.act("status")).linked;
  assert.equal((await second("second",{action:"status"})).linked,!firstLinked);
});
test("duplicate names, changed conversations, and unverified addresses cannot authorize sending",async t=>{
  const f=fixture(t); await f.link();
  const a=await f.act("prepare",{chat:"one",text:"Hello"});
  f.select("two");
  await assert.rejects(f.act("confirm",{ticket:a.ticket}),/changed/);
  f.select("one");
  await assert.rejects(f.act("confirm",{ticket:a.ticket}),/already used/);
  f.unverify();
  await assert.rejects(f.act("prepare",{chat:"one",text:"Hello"}),/verified/);
  assert.deepEqual(f.sent,[]);
});
test("a manual group review binds its visible message to the single-use ticket",async t=>{
  const f=fixture(t); await f.link(); f.unverify(); f.anchor("first-message");
  const input={chat:"one",text:"I will be there"};
  await assert.rejects(f.act("prepare",input),/verified/);
  const a=await f.act("prepare",{...input,reviewContext:true});
  assert.equal(a.context,"Meet at the trailhead");
  assert.equal(a.proof,undefined);
  f.anchor("replacement-message");
  await assert.rejects(f.act("confirm",{ticket:a.ticket,proof:"replacement-message"}),/changed/);
  assert.deepEqual(f.sent,[]);
  const b=await f.act("prepare",{...input,reviewContext:true});
  await f.act("confirm",{ticket:b.ticket,text:"tampered"});
  await assert.rejects(f.act("confirm",{ticket:b.ticket}),/used/);
  assert.deepEqual(f.sent,[{chat:"one",text:input.text}]);
});
test("the approved text and recipient are immutable and dispatch only once",async t=>{
  const f=fixture(t); await f.link();
  const a=await f.act("prepare",{chat:"one",text:"Approved"});
  await assert.rejects(f.act("confirm",{ticket:a.ticket},"other"),/Link your own/);
  const result=await Promise.allSettled([1,2].map(()=>f.act("confirm",{ticket:a.ticket,text:"changed",chat:"two"})));
  assert.equal(result.filter(r=>r.status==="fulfilled").length,1);
  assert.deepEqual(f.sent,[{text:"Approved",chat:"one"}]);
});
test("editing, cancellation, expiry, restarting WhatsApp and local revocation invalidate approval",async t=>{
  const f=fixture(t); await f.link();
  const prepare=()=>f.act("prepare",{chat:"one",text:"Draft"});
  const confirm=a=>f.act("confirm",{ticket:a.ticket});
  const a=await prepare(), b=await prepare();
  await assert.rejects(confirm(a),/already used/);
  await f.act("cancel",{ticket:b.ticket}); await assert.rejects(confirm(b),/already used/);
  const c=await prepare(); f.advance(180001); await assert.rejects(confirm(c),/expired/);
  const d=await prepare(); f.restart(); assert.equal((await f.act("status")).linked,false);
  await assert.rejects(confirm(d),/restarted/);
  offer(f.dir); await assert.rejects(f.act("prepare",{chat:"one",text:"hello"}),/Link your own/);
  assert.deepEqual(f.sent,[]);
});
