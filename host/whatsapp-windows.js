"use strict";
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const {spawn} = require("node:child_process");

const directory = () => path.join(process.env.LOCALAPPDATA || require("node:os").homedir(),"Albatross","whatsapp-windows");
const digest = value => crypto.createHash("sha256").update(value).digest("hex");
function read(dir,name) {
  try { return JSON.parse(fs.readFileSync(path.join(dir,name),"utf8")); }
  catch (e) { if (e.code === "ENOENT") return null; throw Error("The Windows WhatsApp link could not be read."); }
}
function save(dir,name,value,exclusive=false) {
  fs.mkdirSync(dir,{recursive:true});
  const tmp = path.join(dir,crypto.randomUUID()+".tmp");
  try {
    fs.writeFileSync(tmp,JSON.stringify(value),{flag:"wx",mode:0o600});
    if (exclusive) fs.linkSync(tmp,path.join(dir,name));
    else fs.renameSync(tmp,path.join(dir,name));
  } finally { fs.rmSync(tmp,{force:true}); }
}
function ownerFile(id) {
  if (!/^[\da-f-]{36}$/i.test(id)) throw Error("The Windows link code is invalid.");
  return "owner-"+id+".json";
}
function removeClaim(dir,grant) {
  if (grant) fs.rmSync(path.join(dir,ownerFile(grant.id)),{force:true});
}
// Only the Windows tray calls these. No PC route returns a code or creates an offer.
function offer(dir=directory()) {
  const previous=read(dir,"offer.json");
  const code = crypto.randomBytes(8).toString("hex").toUpperCase();
  save(dir,"offer.json",{id:crypto.randomUUID(),hash:digest(code),expires:Date.now()+300000});
  removeClaim(dir,previous);
  return code;
}
function revoke(dir=directory()) {
  const grant=read(dir,"offer.json");
  fs.rmSync(path.join(dir,"offer.json"),{force:true});
  removeClaim(dir,grant);
}
function run(q) {
  const executable = [path.join(__dirname,"native","WhatsAppBridge.exe"),
    path.join(__dirname,"../desktop/bundle/host/native/WhatsAppBridge.exe")].find(p=>fs.existsSync(p));
  if (!executable) throw Error("Update Albatross for Windows to install the WhatsApp connector.");
  return new Promise((resolve,reject) => {
    const child=spawn(executable,[],{windowsHide:true,stdio:["pipe","pipe","ignore"]});
    const chunks=[];
    let size=0;
    const timeout=setTimeout(()=>child.kill(),/^send|^stickers$/.test(q.action)?50000:30000);
    child.once("error",()=>{clearTimeout(timeout);reject(Error("The Windows WhatsApp connector could not start."));});
    child.stdout.on("data",chunk=>{size+=chunk.length;if(size>24*1024*1024)child.kill();else chunks.push(chunk);});
    child.stdin.on("error",()=>{});
    child.once("close",code=>{
      clearTimeout(timeout);
      try {
        if(code!==0) throw Error("The Windows app did not respond. Check the conversation on the PC.");
        const response=JSON.parse(Buffer.concat(chunks).toString("utf8"));
        if(response.error) throw Error(response.error);
        resolve(response.value);
      } catch(e) { reject(e); }
    });
    child.stdin.end(JSON.stringify(q));
  });
}
const pictureKeys=keys=>Array.isArray(keys)?keys.filter(k=>typeof k==="string" && k.length<=400).slice(0,24):[];
// A reply is exactly one of: text, a picture from this device, or one of the PC's own stickers.
function replyContent(q) {
  if([q.image,q.sticker].filter(Boolean).length+(q.text?1:0)>1) throw Error("Send text, a picture and a sticker separately.");
  if(q.image) {
    if(typeof q.image!=="string" || q.image.length>12e6 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(q.image)) throw Error("This picture could not be read.");
    return {image:q.image};
  }
  if(q.sticker) return {sticker:String(q.sticker)};
  const text=typeof q.text==="string"?q.text.replace(/\r\n/g,"\n").trim():"";
  if(!text || text.length>4000) throw Error("Enter a reply of 1–4000 characters.");
  return {text};
}
function connector(dir,native,now=Date.now) {
  let queue=Promise.resolve(), draft=null, shown=null;   // shown: the PC's own stickers as last listed, for one chat
  function grant() { return read(dir,"offer.json"); }
  function owner() {
    const active=grant();
    return active ? read(dir,ownerFile(active.id)) : null;
  }
  async function handle(user,q) {
    if (!user) throw Error("Sign in to connect WhatsApp for Windows.");
    const link=owner();
    if(q.action==="status") {
      if(!link || link.user!==user) return {linked:false};
      if(q.inbox===true) {
        const result=await native({action:"inbox",instance:link.instance,withHistory:q.withHistory===true,
          skipView:typeof q.skipView==="string"?q.skipView:""});
        if(owner()?.id!==link.id) return {linked:false};
        return result?.linked ? {...result,media:true} : result;
      }
      const app=await native({action:"probe"});
      return app.instance===link.instance ? {linked:true,media:true} : {linked:false};
    }
    if(q.action==="link") {
      const offer=grant();
      if(link || !offer || offer.expires<now() || typeof q.code!=="string" || q.code.length!==16 || digest(q.code)!==offer.hash)
        throw Error("That Windows link code is invalid or expired. Get a new code from the Albatross tray.");
      const {instance}=await native({action:"probe"});
      if(grant()?.id!==offer.id || now()>offer.expires) throw Error("The Windows link code changed or expired.");
      try { save(dir,ownerFile(offer.id),{id:offer.id,user,instance},true); }
      catch (e) { if(e.code==="EEXIST") throw Error("That Windows code was already used."); throw e; }
      if(grant()?.id!==offer.id) { removeClaim(dir,offer); throw Error("The Windows link was replaced."); }
      draft=null;
      return {linked:true};
    }
    if(!link || link.user!==user) throw Error("Link your own Windows WhatsApp app first.");
    if(q.action==="disconnect") { revoke(dir); draft=shown=null; return {}; }
    const invoke=async (action,args={})=>{
      if(owner()?.id!==link.id) throw Error("The Windows WhatsApp link changed.");
      const result=await native({action,instance:link.instance,...args});
      if(owner()?.id!==link.id) throw Error("The Windows WhatsApp link changed.");
      return result;
    };
    switch(q.action) {
      case "list": return invoke("list");
      case "open": return invoke("open",{key:q.key,withHistory:q.withHistory===true});
      case "verify": return invoke("verify",{chat:q.chat});
      case "scroll": return invoke("scroll",{direction:q.direction});
      case "read": case "earlier": return invoke(q.action,{chat:q.chat,before:q.action==="earlier"?q.before:"",verified:q.verified===true});
      case "pictures": return invoke("pictures",{chat:q.chat,keys:pictureKeys(q.keys),show:q.show===true});
      case "photo": return invoke("photo",{chat:q.chat,key:q.key});
      case "stickers": {
        shown=null;
        const {stickers}=await invoke("stickers",{chat:q.chat});
        const list=stickers.map(s=>({id:crypto.randomUUID(),name:s.name,print:s.print,image:s.image}));
        shown={id:link.id,chat:q.chat,until:now()+900000,list};
        return {stickers:list.map(({id,image})=>({id,image}))};
      }
      case "prepare": {
        const content=replyContent(q);
        if(content.sticker) {
          const known=shown && shown.id===link.id && shown.chat===q.chat && shown.until>now() ? shown.list.find(s=>s.id===content.sticker) : null;
          if(!known) throw Error("Open the stickers again and choose one.");
          content.sticker=known;
        }
        const reviewContext=q.reviewContext===true;
        const c=await invoke("prepare",{chat:q.chat,reviewContext});
        const anchored=reviewContext && typeof c.proof==="string" && c.proof.length>0 && typeof c.context==="string" && c.context.length>0;
        if((!c.identifiable && !anchored) || c.chat!==q.chat) throw Error("The recipient could not be verified.");
        draft={ticket:crypto.randomUUID(),id:link.id,until:now()+180000,chat:c.chat,proof:anchored?c.proof:"",...content};
        return {ticket:draft.ticket,chat:c.chat,name:c.name,address:c.address,context:anchored?c.context:"",text:content.text||"",
          image:content.image||content.sticker?.image||""};
      }
      case "cancel": if(draft?.id===link.id && draft.ticket===q.ticket) draft=null; return {};
      case "confirm": {
        const d=draft;
        if(!d || d.id!==link.id || d.ticket!==q.ticket || d.until<now()) throw Error("This approval expired or was already used. Review a new draft.");
        draft=null;
        const to={chat:d.chat,grantId:link.id,proof:d.proof};
        if(d.image) return invoke("sendpicture",{...to,image:d.image.slice(d.image.indexOf(",")+1)});
        if(d.sticker) return invoke("sendsticker",{...to,name:d.sticker.name,print:d.sticker.print});
        return invoke("send",{...to,text:d.text});
      }
      default: throw Error("Unknown Windows WhatsApp action.");
    }
  }
  return (user,q)=>{
    const result=queue.then(()=>handle(user,q));
    queue=result.catch(()=>{});
    return result;
  };
}
let service;
async function whatsapp(method,user,q) {
  if(method!=="POST") return [405,{error:"Use POST."}];
  if(!user) return [401,{error:"Sign in to connect WhatsApp for Windows."}];
  if(process.platform!=="win32") return [409,{error:"Choose a Windows PC to use WhatsApp for Windows."}];
  service ||= connector(directory(),run);
  try { return [200,await service(user,q)]; } catch(e) { return [409,{error:e.message}]; }
}
module.exports={offer,revoke,whatsapp,connector,replyContent};
