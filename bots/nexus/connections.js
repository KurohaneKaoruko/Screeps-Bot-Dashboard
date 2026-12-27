import { $, $$, esc, panel, requestJson, post } from "./ui.js";
import { officialServer, serverBase } from "./profiles.js";

function connectionRow({id,base,account,shard},active,saved=true){
 const command=active ? '<button type="button" class="secondary-button" data-operation="disconnect">断开</button>' :
 '<button type="button" class="secondary-button" data-operation="connect">连接</button>';
 return `<div class="connection-row" data-profile="${esc(id)}">
  <div><strong>${esc(account)}</strong> ${active ? '<small class="good">已连接</small>' : ''}
  <span>${esc(base)} · ${esc(shard)}${saved ? '' : ' · 临时连接'}</span></div>
  <div class="tools">${command}${saved ? '<button type="button" class="link bad" data-operation="forget">删除</button>' : ''}</div>
 </div>`;
}

export function browserConnections(el,c,refresh,toast){
 el.innerHTML = '<div class="browser-connections">'+panel("添加游戏连接",`
 <form class="control-form" id="browser-login" autocomplete="off" method="post">
   <div class="fields">
    <label class="wide">游戏服务器地址<input type="url" name="base" required placeholder="https://screeps.com" spellcheck="false" autocapitalize="none" aria-describedby="server-hint"></label>
    <div class="hint wide" id="server-hint" role="status"></div>
    <label>分片<input name="shard" value="shard0" required maxlength="32" pattern="[A-Za-z0-9_\\-]+" spellcheck="false" autocapitalize="none"></label>
    <label>登录方式<select name="method"><option value="token">Token</option><option value="password">账号和密码</option></select></label>
    <label class="wide">游戏 Token<input type="password" name="token" required autocomplete="off" placeholder="粘贴访问令牌"></label>
    <label hidden>用户名或邮箱<input name="email" autocomplete="off" spellcheck="false" autocapitalize="none" required disabled></label>
    <label hidden>游戏密码<input type="password" name="password" autocomplete="off" required disabled></label>
   </div>
   <label class="check"><input type="checkbox" name="sharded">使用分片服务器的地图和控制台协议</label>
   <label class="check"><input type="checkbox" name="remember">在此浏览器记住登录</label>
   <p class="hint">密码仅用于向所填游戏服换取 Token。默认刷新即断开，勾选后在本机浏览器保存连接和 Token。请只连接可信服务器。</p>
   <div class="tools"><button type="submit" class="primary-button">验证并连接</button><span role="status" class="hint" id="browser-status"></span></div>
 </form>`, '<small>浏览器连接 · '+(c.canControl ? '可执行指令' : '只读')+'</small>') +
 '<div id="browser-profiles"></div></div><div id="diagnostics"></div>';
 const form=$("#browser-login",el), list=$("#browser-profiles",el), status=$("#browser-status",el), hint=$("#server-hint",el);
 const fields=form.elements;
 let pending=false;
 function authFields(){
  for(const key of ["token","email","password"]){
   const input=fields.namedItem(key);
   input.disabled=(fields.namedItem("method").value==="token") !== (key==="token");
   input.closest("label").hidden=input.disabled;
   if(input.disabled)input.value="";
  }
 }
 function checkServer(){
  const input=fields.namedItem("base");
  let message="", base=null;
  try {
   if(input.value)base=serverBase(input.value,location.protocol);
  }catch(err){message=err.message;}
  input.setCustomValidity(message);
  hint.classList.toggle("bad",!!message);
  hint.textContent=message || (!input.value.trim()
   ? "官方服填写 https://screeps.com，其它服务器填写完整地址；API 通过本站同源代理访问，WebSocket 直连。"
   : base===officialServer
    ? "官方服务器通过本站同源代理访问 API，WebSocket 直连。请使用 Screeps Token 或账号密码登录。"
    : input.value.startsWith("http:") ? "HTTP 会明文传输登录信息，请优先使用 HTTPS。" : "游戏 API 通过本站同源代理访问，WebSocket 将直连该服务器。");
  return !message;
 }
 fields.namedItem("base").addEventListener("input",checkServer);
 fields.namedItem("base").addEventListener("change",()=>{
  if(checkServer() && fields.namedItem("base").value){
   const host=new URL(fields.namedItem("base").value).hostname;
   fields.namedItem("sharded").checked=host==="screeps.com" || host.endsWith(".screeps.com");
  }
 });
 fields.namedItem("method").addEventListener("change",authFields);
 authFields();checkServer();
 async function draw(){
  const {connections}=await requestJson("/api/connections");
  const temporary=c.connected && !connections.some(item=>item.id===c.connectionId);
  const current=temporary ? connectionRow({id:c.connectionId,base:c.server,account:c.account,shard:c.shard},true,false) : "";
  list.innerHTML=panel("此浏览器的连接", (current+connections.map(item=>connectionRow(item,item.id===c.connectionId)).join("")) || '<p class="hint">尚未保存连接。添加时勾选「记住登录」，下次即可从这里连接。</p>', '<small>'+connections.length+' 个已保存</small>');
 }
 async function change(operation,input){
  if(pending)return;
  pending=true;
  const enabled=$$(".browser-connections :is(button,input,select):enabled",el);
  for(const element of enabled)element.disabled=true;
  status.classList.remove("bad");
  status.textContent=operation==="connect" ? "正在验证账号…" : "处理中…";
  try{
   await post(operation,input);
   status.textContent="";
   if(operation==="forget" && c.connectionId!==input.id)await draw();
   else await refresh();
   toast({connect:"游戏账号已连接",forget:"已删除本机登录信息",disconnect:"已断开连接"}[operation]);
  }catch(err){
   status.textContent=err.message;
   status.classList.add("bad");
  }finally{
   pending=false;
   for(const element of enabled)element.disabled=false;
  }
 }
 form.addEventListener("submit",event=>{
  event.preventDefault();
  if(pending || !checkServer())return;
  const input=Object.fromEntries(new FormData(form));
  fields.namedItem("password").value="";
  fields.namedItem("token").value="";
  void change("connect",input);
 });
 list.addEventListener("click",event=>{
  const button=event.target.closest("[data-operation]");
  if(!button)return;
  const operation=button.dataset.operation,row=button.closest("[data-profile]");
  if(operation==="forget" && !window.confirm("删除此浏览器保存的连接和 Token？当前使用该连接的页面会断开。"))return;
  void change(operation,{id:row.dataset.profile});
 });
 void draw().catch(err=>{list.textContent=err.message;});
}
