import {readFile,writeFile} from "node:fs/promises";
const e=process.env, file="site/dados.json";
const data=JSON.parse(await readFile(file,"utf8"));
async function json(url,opt){
  const r=await fetch(url,{...opt,signal:AbortSignal.timeout(20000)});
  const j=await r.json();
  if(!r.ok||(j.error&&j.error.code!=="ok")) throw new Error("HTTP "+r.status+" "+(j.error?.message??j.error_description??""));
  return j;
}
async function youtube(){
  const api=(path,q)=>json("https://www.googleapis.com/youtube/v3/"+path+"?"+new URLSearchParams({...q,key:e.YOUTUBE_API_KEY}));
  const c=(await api("channels",{part:"statistics,contentDetails",forHandle:"WelintonLive"})).items[0];
  let ids=[],pageToken="";
  do{const p=await api("playlistItems",{part:"contentDetails",playlistId:c.contentDetails.relatedPlaylists.uploads,maxResults:50,pageToken});
    ids.push(...p.items.map(i=>i.contentDetails.videoId));pageToken=p.nextPageToken??""}while(pageToken&&ids.length<5000);
  const cur=JSON.parse(await readFile("curadoria.json","utf8").catch(x=>{if(x.code==="ENOENT")return"{}";throw x}));
  const list=[];
  for(let i=0;i<ids.length;i+=50){
    const v=await api("videos",{part:"snippet,statistics,contentDetails,liveStreamingDetails,status",id:ids.slice(i,i+50).join(",")});
    for(const x of v.items){
      if(x.status.privacyStatus!=="public"||x.snippet.liveBroadcastContent==="upcoming"||cur.ocultar?.includes(x.id))continue;
      const [,d=0,h=0,m=0,s=0]=x.contentDetails.duration.match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/)??[];
      const sec=d*86400+h*3600+m*60+ +s;
      const tab=cur.tipo?.[x.id]??(x.liveStreamingDetails?"live":sec<=180?"short":"video");
      list.push({id:x.id,tab,title:x.snippet.title,date:x.snippet.publishedAt,views:Number(x.statistics.viewCount??0),pinned:!!cur.fixar?.includes(x.id),
        url:"https://www.youtube.com/watch?v="+x.id,thumb:(x.snippet.thumbnails.maxres??x.snippet.thumbnails.high).url});
    }
  }
  const n={};
  data._conteudo=[...list].sort((a,b)=>b.views-a.views).filter(x=>(n[x.tab]=(n[x.tab]??0)+1)<=30||x.pinned);
  console.log("Publicações encontradas: "+list.length+" "+JSON.stringify(n));
  data._yt={views:Number(c.statistics.viewCount),at:new Date().toISOString()};
  return Number(c.statistics.subscriberCount);
}
async function page(url){
  const r=await fetch(url,{headers:{"User-Agent":"Mozilla/5.0 (compatible; WelintonSite/1.0; +https://welintonmf.github.io/welinton/)","Accept-Language":"en-US,en"},signal:AbortSignal.timeout(20000)});
  if(!r.ok) throw new Error("página recusou o acesso, HTTP "+r.status);
  return r.text();
}
function toNumber(t){
  const m=String(t).trim().match(/^(\d[\d.,]*)\s*(k|m|b|mil|mi|bi)?$/i);
  if(!m) throw new Error("formato de número desconhecido: "+t);
  const k={k:1e3,mil:1e3,m:1e6,mi:1e6,b:1e9,bi:1e9}[m[2]?.toLowerCase()];
  return {n:k?Math.round(Number(m[1].replace(",","."))*k):Number(m[1].replace(/[.,]/g,"")),aprox:!!k};
}
const instagram=user=>async()=>{
  const html=await page("https://www.instagram.com/"+user+"/");
  const d=html.match(/<meta[^>]+(?:property="og:description"|name="description")[^>]*>/i)?.[0]?.match(/content="([^"]*)"/i)?.[1]?.replace(/&#064;|&#x40;/gi,"@");
  if(!d||!d.toLowerCase().includes("@"+user+")")) throw new Error("sem os dados do perfil (provável tela de login ou bloqueio)");
  const m=d.match(/([\d.,]+\s?[KMB]?)\s+Followers/i);
  if(!m) throw new Error("campo de seguidores não encontrado");
  return toNumber(m[1]);
};
const tiktok=user=>async()=>{
  const html=await page("https://www.tiktok.com/@"+user);
  const raw=html.match(/<script[^>]*id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/)?.[1];
  if(!raw) throw new Error("bloco de dados não encontrado (provável bloqueio)");
  const info=JSON.parse(raw).__DEFAULT_SCOPE__?.["webapp.user-detail"]?.userInfo;
  if(info?.user?.uniqueId?.toLowerCase()!==user) throw new Error("os dados não são do perfil @"+user);
  const n=info.stats?.followerCount;
  if(!Number.isInteger(n)) throw new Error("followerCount ausente");
  return {n,aprox:false};
};
const sources=[
 ["YouTube",e.YOUTUBE_API_KEY,youtube],
 ["Instagram Welinton",true,instagram("welintonpro"),true],
 ["Instagram Welinton Live",true,instagram("welintonofc"),true],
 ["TikTok",true,tiktok("welintongod"),true]
];
let failed=false;
const dia=new Date().toISOString().slice(0,10);
data._tentativas??={};data._erros??={};
for(const [name,secret,get,daily] of sources){
  if(daily&&data._tentativas[name]===dia){console.log(name+": já consultado hoje");continue}
  if(daily) data._tentativas[name]=dia;
  if(!secret){console.log(name+": sem credencial, ignorado");continue}
  try{
    const res=await get(),n=daily?res.n:res;
    const old=data[name]?.followers;
    if(daily&&(n<=0||(old&&Math.abs(n-old)/old>0.5))) throw new Error("valor suspeito ("+n+", anterior "+old+")");
    if(!Number.isFinite(n)) throw new Error("resposta sem número");
    if(daily&&res.aprox&&old&&Math.abs(n-old)<=n*0.01){console.log(name+": página só mostra valor abreviado ("+n+"), mantido o exato "+old+" com a data anterior");continue}
    data[name]={followers:n,at:new Date().toISOString(),...(res.aprox&&{aprox:true})};
    delete data._erros[name];
    console.log(name+": "+n);
  }catch(err){failed=true;data._erros[name]={erro:err.message,em:new Date().toISOString()};console.log("::error::"+name+": "+err.message+" (último valor mantido)")}
}
const hoje=new Date().toISOString().slice(0,10),snap={dia:hoje,youtube:data.YouTube?.followers,views:data._yt?.views};
data._historico=[...(data._historico??[]).filter(x=>x.dia!==hoje),snap];
await writeFile(file,JSON.stringify(data,null,2));
if(failed) process.exitCode=1;
