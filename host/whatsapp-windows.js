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
    const timeout=setTimeout(()=>child.kill(),30000);
    child.once("error",()=>{clearTimeout(timeout);reject(Error("The Windows WhatsApp connector could not start."));});
    child.stdout.on("data",chunk=>{size+=chunk.length;if(size>3*1024*1024)child.kill();else chunks.push(chunk);});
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
function connector(dir,native,now=Date.now) {
  let queue=Promise.resolve(), draft=null;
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
        return result;
      }
      const app=await native({action:"probe"});
      return {linked:app.instance===link.instance};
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
    if(q.action==="disconnect") { revoke(dir); draft=null; return {}; }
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
      case "prepare": {
        const text=typeof q.text==="string"?q.text.replace(/\r\n/g,"\n").trim():"";
        if(!text || text.length>4000) throw Error("Enter a reply of 1–4000 characters.");
        const reviewContext=q.reviewContext===true;
        const c=await invoke("prepare",{chat:q.chat,reviewContext});
        const anchored=reviewContext && typeof c.proof==="string" && c.proof.length>0 && typeof c.context==="string" && c.context.length>0;
        if((!c.identifiable && !anchored) || c.chat!==q.chat) throw Error("The recipient could not be verified.");
        draft={ticket:crypto.randomUUID(),id:link.id,until:now()+180000,chat:c.chat,proof:anchored?c.proof:"",text};
        return {ticket:draft.ticket,chat:c.chat,name:c.name,address:c.address,context:anchored?c.context:"",text};
      }
      case "cancel": if(draft?.id===link.id && draft.ticket===q.ticket) draft=null; return {};
      case "confirm": {
        const d=draft;
        if(!d || d.id!==link.id || d.ticket!==q.ticket || d.until<now()) throw Error("This approval expired or was already used. Review a new draft.");
        draft=null;
        return invoke("send",{chat:d.chat,text:d.text,grantId:link.id,proof:d.proof});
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
module.exports={offer,revoke,whatsapp,connector};
