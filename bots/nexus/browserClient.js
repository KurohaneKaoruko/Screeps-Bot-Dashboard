import settings from "./config.json" with { type: "json" };
import { compileCommand } from "./commands.js";
import { setupTarget, updateSnapshot } from "./snapshot.js";
import { openStream } from "./gameStream.js";
import { browserMemory, browserFrames } from "./browserCodec.js";
import { officialServer, profileStore, serverBase, shardName } from "./profiles.js";

const randomId = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b=>b.toString(16).padStart(2,"0")).join("");
const socketOptions = { connect: url=>new WebSocket(url), decode:browserFrames, randomId, terminate:ws=>ws.close() };
const invalidLogin = () => Object.assign(Error("登录未通过或令牌已失效，请重新输入登录信息。"), {status:401});

// 请求只发往用户选择的游戏端点（自定义服经本站同源代理）。禁止携带网页 Cookie、跟随跳转或透传远端错误正文。
export async function gameRequest(target, path, body, signin=false) {
 const token=target.token;
 const headers=signin ? {} : {"X-Token":token,"X-Username":token};
 if(body) headers["Content-Type"]="application/json";
 const official=target.base===officialServer;
 const url=official ? "/api/official/"+path.replace(/^\/api\//,"") : "/api/game-proxy?target="+encodeURIComponent(target.base+path);
 let response;
 try {
  response=await fetch(url,{
   headers, method:body?"POST":"GET", body:body?JSON.stringify(body):undefined,
   cache:"no-store", credentials:"omit", redirect:"error", referrerPolicy:"no-referrer",
   signal:AbortSignal.any([target.abort.signal,AbortSignal.timeout(settings.requestTimeoutMs)]),
  });
 }catch(e){
  if(target.abort.signal.aborted) throw Error("连接已更换");
  if(e.name==="TimeoutError")throw Error("游戏服务器响应超时，请核对地址");
  throw Error(official ? "无法读取官方服接口，请确认通过已部署的面板域名访问。" : "无法连接游戏服务器或面板代理，请检查服务器地址与网络。");
 }
 const data=await response.json().catch(()=>null);
 if([401,403].includes(response.status) || /not authorized|unauthorized/i.test(data?.error??"")) throw invalidLogin();
 if(!response.ok || !data || data.error){
  const error=Error(signin?"登录失败，请核对服务器、账号和密码。":"游戏接口返回异常 (HTTP "+response.status+")");
  error.invalidRoom=data?.error==="invalid room";
  throw error;
 }
 const next=response.headers.get("X-Token");
 if(!signin && next && token===target.token && !target.abort.signal.aborted)target.token=next;
 return data;
}

export function createBrowserClient(win,readOnly=false) {
 const profiles=profileStore(win);
 let current, connecting, error="", initialized=false;
 function close(t) { if(!t)return; t.abort.abort(); t.stream?.close(); }
 function disconnect(){
  close(connecting); close(current); connecting=current=null;
  profiles.select(null); error="";
 }
 function config(){
  return {browser:true,connected:!!current,server:current?.base??"",account:current?.account??"",shard:current?.shard??"",
   connectionId:current?.id,canConnect:true,canControl:!readOnly,stream:current?.stream?.state().online??false,
   detailRefreshMs:settings.detailRefreshMs,consoleRefreshMs:settings.consoleRefreshMs,marketRefreshMs:settings.marketRefreshMs,refreshMs:settings.refreshMs};
 }
 async function connect(input){
  const saved=input.id?profiles.get(input.id):null;
  if(input.id && !saved)throw Error("该登录已删除，请重新添加");
  const source=saved??input;
  const base=serverBase(source.base,win.location.protocol);
  const shard=shardName(source.shard);
  const remember=!!saved || input.remember==="on";
  let token=String(source.token??"").trim();
  const target={base,shard,id:saved?.id??randomId(12),sharded:saved?!!saved.sharded:input.sharded==="on",abort:new AbortController(),
   get token(){return token;},set token(value){
    if(value===token)return;
    if(remember && current===target){try{profiles.rotate(target.id,token,value);}catch{error="令牌更新未能保存，请重新登录。";}}
    token=value;
   }};
  close(connecting);connecting=target;
  try{
   if(!saved && input.method==="password"){
    const email=String(input.email??"").trim();
    if(!email || !input.password)throw Error("请填写账号和密码");
    const data=await gameRequest(target,"/api/auth/signin",{email,password:input.password},true);
    if(typeof data.token!=="string" || !data.token)throw invalidLogin();
    target.token=data.token;
   }
   if(!target.token || /[^\x21-\x7e]/.test(target.token))throw Error("请输入有效 Token");
   const get=path=>gameRequest(target,path);
   const me=await get("/api/auth/me");
   if(typeof me._id!=="string" || !me._id || (saved && saved.userId!==me._id)) throw invalidLogin();
   if(connecting!==target)throw Error("已取消连接");
   target.userId=me._id;target.account=typeof me.username==="string" && me.username || me._id;
   setupTarget(target,get, t=>openStream(t,socketOptions));
   if(remember)profiles.put(target);
   close(current);current=target;connecting=null;error="";
   profiles.select(remember?target.id:null);
  } catch(err){close(target); if(connecting===target)connecting=null;throw err;}
 }
 async function sample(t){
  const get=async path=>{
 const data=await gameRequest(t,path);
 if(path==="/api/auth/me" && data._id!==t.userId)throw invalidLogin();
 return data;
};
  try{
   const payload=await get("/api/user/memory?path=Nexus&shard="+encodeURIComponent(t.shard));
   const nexus=await browserMemory(payload);
   await updateSnapshot(t,nexus,get,()=>current===t);
   if(t===current)error="";
  } catch(err){
   if(t!==current)return;
   t.offline=true;
   if(err.status===401){close(t);current=null;profiles.select(null);}
   error=err instanceof SyntaxError ? "无法解析游戏内存，请核对服务器和分片。" : err.message;
  }
 }
 async function dashboard(){
  if(!initialized){
   initialized=true;
   const id=profiles.selected();
   if(id)try{await connect({id});}catch(err){profiles.select(null);error=err.message;}
  }
  const t=current;
  if(t) {
   t.sampling??=sample(t).finally(()=>{t.sampling=null;});
   await t.sampling;
  }
  return {config:config(), data:current?.latest,stale:!!current?.offline,message:error || (current?undefined:"在此浏览器添加游戏账号即可查看房间。")};
 }
 async function request(path,options={}){
  const url=new URL(path,win.location.href);
  const route=url.pathname;
  const input=options.body?JSON.parse(options.body):{};
  if(options.method==="POST"){
   if(route==="/api/connect"){initialized=true;await connect(input);return {ok:true};}
   if(route==="/api/disconnect"){disconnect();return {ok:true};}
   if(route==="/api/forget"){
    profiles.remove(input.id);
    if(current?.id===input.id || connecting?.id===input.id)disconnect();
    return {ok:true};
   }
   if(route!=="/api/control" || readOnly) throw Error("当前连接不允许执行该操作");
   const t=current;
   if(!t || connecting || t.id!==input.connectionId || t.account!==input.account || t.base!==input.server || t.shard!==input.shard)throw Error("连接已更换，请重新确认目标");
   if(!t.stream.state().online)throw Error("游戏控制台未连接，请稍后重试");
   const expression=compileCommand(input.action,input.values);
   return t.stream.execute(input.action,expression,body=>gameRequest(t,"/api/user/console",body));
  }
  if(route==="/api/dashboard")return dashboard();
  if(route==="/api/config")return config();
  if(route==="/api/connections")return {connections:profiles.list()};
  const t=current;
  if(route==="/api/console" && !readOnly)return {online:config().stream,lines:t?.stream.logs??[]};
  if(!t?.latest)throw Error("等待游戏快照");
  let result;
  if(route==="/api/market")result=await t.market(url.searchParams.get("resource"));
  else if(route==="/api/world")result=t.world.view(url.searchParams);
  else if(route.startsWith("/api/rooms/"))result=await t.world.detail(route.slice(11));
  if(t!==current || options.signal?.aborted)throw new DOMException("已取消","AbortError");
  if(!result || result.unavailable)throw Error("无法读取该视图");
  return result;
 }
 win.addEventListener("storage",evt=>{
  if(evt.key!==null && evt.key!==profiles.key)return;
  const id=profiles.selected();
  if(id && !profiles.get(id)){disconnect();win.location.reload();}
 });
 win.addEventListener("pagehide",()=>{close(current);close(connecting);});
 return {request};
}
