import config from "./config.json" with { type: "json" };

// 私服 Memory 使用 gzip，SockJS 消息也可能是带 zlib 头的 deflate。
async function expand(raw) {
 if (raw.length > 2 * config.memoryMaxBytes) throw Error("压缩数据超过面板上限");
 if (!raw.startsWith("gz:")) return raw;
 if (typeof DecompressionStream !== "function") throw Error("浏览器缺少解压支持，请更新浏览器");
 const bytes = Uint8Array.from(atob(raw.slice(3)), c=>c.charCodeAt(0));
 const format = bytes[0]===31 && bytes[1]===139 ? "gzip" : "deflate";
 const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format)).getReader();
 const decoder = new TextDecoder();
 let size=0, result="";
 while(true){
   const {done,value}=await reader.read();
   if(done) return result+decoder.decode();
   size+=value.byteLength;
   if(size>config.memoryMaxBytes){await reader.cancel(); throw Error("解压数据超过面板上限");}
   result+=decoder.decode(value,{stream:true});
 }
}

export async function browserMemory(payload){
 let value = payload && typeof payload==="object" && Object.hasOwn(payload,"data") ? payload.data : payload;
 for(let depth=0;typeof value==="string" && depth<6;depth++){
  value=JSON.parse(await expand(value));
  if (typeof value?.data === "string") value=value.data;
 }
 if(value && typeof value==="object" && Object.hasOwn(value,"Nexus"))value=value.Nexus;
 if(!value || typeof value!=="object" || Array.isArray(value) || payload?.error)throw Error("游戏尚无 Nexus 内存，请核对分片与运行分支");
 return value;
}

export async function browserFrames(data){
 const text = typeof data==="string" ? data : await data.text();
 if(text.length>config.memoryMaxBytes) throw Error("实时帧过大");
 if(!text.startsWith("a")) return [];
 const result=[];
 for(const encoded of JSON.parse(text.slice(1))){
   const frame=typeof encoded==="string" ? await expand(encoded) : encoded;
   result.push(typeof frame==="string" && frame.startsWith("[") ? JSON.parse(frame) : frame);
 }
 return result;
}
