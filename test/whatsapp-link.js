const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const crypto = require("node:crypto");

function setup() {
  let link, chat = "chat-id-alex", now = Date.now(), url = "https://web.whatsapp.com/";
  const sent = [], events = {};
  const chrome = {
    storage:{session:{
      get:async k => ({[k]:structuredClone(link)}),
      set:async v => { link = structuredClone(v.whatsappTabLink); },
      remove:async () => { link = undefined; }
    }},
    tabs:{get:async () => ({url,active:true}),onRemoved:{addListener:fn => events.removed=fn},onUpdated:{addListener:fn => events.updated=fn}},
    scripting:{executeScript:async script => {
      if (script.files) return [];
      const [action,args] = script.args;
      if (args.chat && args.chat !== chat) return [{result:{error:"The conversation changed."}}];
      if (action.startsWith("send")) sent.push(Object.fromEntries(Object.entries({chat,text:args.text,image:args.image,sticker:args.sticker}).filter(e => e[1] !== undefined)));
      return [{result:{value:{name:"Alex",chat}}}];
    }}
  };
  const ctx=vm.createContext({chrome,crypto,URL,Date:{now:()=>now},st:{key:"paired",paused:false},ready:true});
  const source = fs.readFileSync(path.join(__dirname,"../extension/whatsapp.js"),"utf8");
  const bridge = vm.runInContext(source + "\nwaBridge",ctx);
  const remote=(user,action,options) => bridge.remote(user,{action,...options});
  return {bridge,remote,sent,changeChat:()=>{chat="chat-id-sam";},advance:()=>{now+=300001;},navigate:async()=>{
    url="https://example.com/"; await events.updated(7,{url});
  },link:async()=>{
    const {code}=await bridge.local("offer",7);
    await remote("alice","link",{code});
  }};
}
test("a local offer expires and a linked tab belongs to one account",async()=>{
  const f=setup(), offer=await f.bridge.local("offer",7);
  f.advance();
  await assert.rejects(f.remote("alice","link",{code:offer.code}),/expired/);
  await f.link();
  assert.equal((await f.remote("bob","status")).linked,false);
  await assert.rejects(f.remote("bob","list"),/Link your own/);
  await assert.rejects(f.remote("bob","disconnect"),/Link your own/);
  assert.equal((await f.remote("alice","status")).linked,true);
  await f.navigate();
  assert.equal((await f.remote("alice","status")).linked,false);
});
test("confirmation consumes the exact prepared reply once, even on concurrent retries",async()=>{
  const f=setup();await f.link();
  const draft=await f.remote("alice","prepare",{chat:"chat-id-alex",text:"Approved reply"});
  assert.deepEqual(f.sent,[]);
  await assert.rejects(f.remote("bob","confirm",{ticket:draft.ticket}),/Link your own/);
  const results=await Promise.allSettled([1,2].map(()=>f.remote("alice","confirm",{ticket:draft.ticket,text:"changed",chat:"chat-id-sam"})));
  assert.equal(results.filter(r=>r.status==="fulfilled").length,1);
  assert.deepEqual(f.sent,[{chat:"chat-id-alex",text:"Approved reply"}]);
});
test("edited, cancelled, expired and retargeted drafts cannot be sent",async()=>{
  const f=setup();await f.link();
  const prepare=text=>f.remote("alice","prepare",{chat:"chat-id-alex",text});
  const confirm=draft=>f.remote("alice","confirm",{ticket:draft.ticket});
  const a=await prepare("First"), b=await prepare("Edited");
  await assert.rejects(confirm(a),/expired|used/);
  await f.remote("alice","cancel",{ticket:b.ticket});
  await assert.rejects(confirm(b),/expired|used/);
  const c=await prepare("Too late");f.advance();
  await assert.rejects(confirm(c),/expired|used/);
  const d=await prepare("Wrong recipient");f.changeChat();
  await assert.rejects(confirm(d),/conversation changed/);await assert.rejects(confirm(d),/expired|used/);
  assert.deepEqual(f.sent,[]);
});

test("a picture or sticker needs its own review, and what was reviewed is what goes out",async()=>{
  const f=setup();await f.link();
  const image="data:image/jpeg;base64,/9j/4AAQ", sticker="ab".repeat(32);
  assert.equal((await f.remote("alice","status")).media,true);
  for (const bad of [{image:"data:text/html;base64,AAAA"},{image:"https://example.com/x.jpg"},{sticker:"../x"},{image,text:"Hello"},{image,sticker}])
    await assert.rejects(f.remote("alice","prepare",{chat:"chat-id-alex",...bad}));
  const a=await f.remote("alice","prepare",{chat:"chat-id-alex",image});
  assert.deepEqual(f.sent,[]);
  await f.remote("alice","confirm",{ticket:a.ticket,image:"data:image/jpeg;base64,AAAA"});
  await assert.rejects(f.remote("alice","confirm",{ticket:a.ticket}),/expired|used/);
  const b=await f.remote("alice","prepare",{chat:"chat-id-alex",sticker});
  await f.remote("alice","confirm",{ticket:b.ticket});
  assert.deepEqual(f.sent,[{chat:"chat-id-alex",image},{chat:"chat-id-alex",sticker}]);
});
