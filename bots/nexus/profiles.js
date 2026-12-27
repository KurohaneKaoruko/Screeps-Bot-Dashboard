// 存储以部署目录分组。密码只用于一次 sign-in，保存的连接只包含经验证的 Token。
export const officialServer = "https://screeps.com";

export function serverBase(raw, pageProtocol) {
 let url;
 try { url=new URL(String(raw).trim()); } catch { throw Error("请填写完整服务器地址，包含 https:// 或 http://"); }
 if(!["https:","http:"].includes(url.protocol) || url.username || url.password || url.search || url.hash || /[?#\\]/.test(raw)) throw Error("服务器地址只允许协议、主机、端口和路径");
 if(pageProtocol==="https:" && url.protocol==="http:") throw Error("HTTPS 页面无法连接 HTTP 游戏服。请使用 HTTPS 游戏地址。");
 return url.origin+url.pathname.replace(/\/+$/, "");
}

export function shardName(input){
 const name=String(input??"").trim();
 if(!/^[A-Za-z0-9_-]{1,32}$/.test(name)) throw Error("分片名只允许字母、数字、下划线或短横线，最多 32 位");
 return name;
}

export function profileStore(win) {
 const key="nexus.dashboard.v1:"+new URL(".",win.location.href).pathname;
 function read(){
  try {
   const rows=JSON.parse(win.localStorage.getItem(key) || "[]");
   if(!Array.isArray(rows))return [];
   return rows.filter(p=>p && [p.id,p.base,p.userId,p.account,p.shard,p.token].every(v=>typeof v==="string" && v.length>0) && /^[0-9a-f]{24}$/.test(p.id));
  }catch{return [];}
 }
 function save(rows){
  try {
   if(rows.length)win.localStorage.setItem(key,JSON.stringify(rows));
   else win.localStorage.removeItem(key);
  }catch{throw Error("浏览器不允许保存连接，请关闭记住登录后重试");}
 }
 function select(id){
  try{if(id)win.sessionStorage.setItem(key,id);else win.sessionStorage.removeItem(key);}catch{ /* 禁用会话存储仍可在本页连接 */ }
 }
 return {
  key,
  selected(){try{return win.sessionStorage.getItem(key);}catch{return null;}},
  select,
  list:()=>read().map(({id,account,base,shard})=>({id,account,base,shard})),
  get:id=>read().find(row=>row.id===id),
  put({id,account,userId,base,shard,token,sharded}){
   const rows=read().filter(p=>p.id!==id && (p.base!==base || p.userId!==userId || p.shard!==shard));
   save([...rows,{id,account,userId,base,shard,token,sharded}]);
  },
  rotate(id,previous,token){
   const rows=read(), row=rows.find(p=>p.id===id);
   if(!row || row.token!==previous) return;
   row.token=token;save(rows);
  },
  remove(id){save(read().filter(p=>p.id!==id));},
 };
}
