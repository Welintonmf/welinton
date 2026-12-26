import {readFile,writeFile} from "node:fs/promises";
const e=process.env, file="site/dados.json";
const data=JSON.parse(await readFile(file,"utf8"));
async function json(url,opt){
  const r=await fetch(url,{...opt,signal:AbortSignal.timeout(20000)});
  const j=await r.json();
  if(!r.ok||(j.error&&j.error.code!=="ok")) throw new Error("HTTP "+r.status+" "+(j.error?.message??j.error_description??""));
  return j;
}
const instagram=token=>async()=>(await json("https://graph.instagram.com/me?fields=username,followers_count&access_token="+encodeURIComponent(token))).followers_count;
async function youtube(){
  const api=(path,q)=>json("https://www.googleapis.com/youtube/v3/"+path+"?"+new URLSearchParams({...q,key:e.YOUTUBE_API_KEY}));
  const c=(await api("channels",{part:"statistics,contentDetails",forHandle:"WelintonLive"})).items[0];
  let ids=[],pageToken="";
  do{const p=await api("playlistItems",{part:"contentDetails",playlistId:c.contentDetails.relatedPlaylists.uploads,maxResults:50,pageToken});
    ids.push(...p.items.map(i=>i.contentDetails.videoId));pageToken=p.nextPageToken??""}while(pageToken&&ids.length<500);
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
  data._conteudo=list;
  data._yt={views:Number(c.statistics.viewCount),at:new Date().toISOString()};
  return Number(c.statistics.subscriberCount);
}
const sources=[
 ["YouTube",e.YOUTUBE_API_KEY,youtube],
 ["Instagram Welinton",e.IG_PRO_TOKEN,instagram(e.IG_PRO_TOKEN)],
 ["Instagram Welinton Live",e.IG_LIVE_TOKEN,instagram(e.IG_LIVE_TOKEN)],
 ["TikTok",e.TT_REFRESH_TOKEN,async()=>{
   const t=await json("https://open.tiktokapis.com/v2/oauth/token/",{method:"POST",body:new URLSearchParams({client_key:e.TT_CLIENT_KEY,client_secret:e.TT_CLIENT_SECRET,grant_type:"refresh_token",refresh_token:e.TT_REFRESH_TOKEN})});
   if(t.refresh_token!==e.TT_REFRESH_TOKEN) console.log("::warning::TikTok enviou um novo refresh token. Gere e salve o token novamente se a próxima execução falhar.");
   const u=await json("https://open.tiktokapis.com/v2/user/info/?fields=follower_count",{headers:{Authorization:"Bearer "+t.access_token}});
   return u.data.user.follower_count}]
];
let failed=false;
for(const [name,secret,get] of sources){
  if(!secret){console.log(name+": sem credencial, ignorado");continue}
  try{
    const n=await get();
    if(!Number.isFinite(n)) throw new Error("resposta sem número");
    data[name]={followers:n,at:new Date().toISOString()};
    console.log(name+": "+n);
  }catch(err){failed=true;console.log("::error::"+name+": "+err.message+" (último valor mantido)")}
}
const hoje=new Date().toISOString().slice(0,10),snap={dia:hoje,youtube:data.YouTube?.followers,views:data._yt?.views};
data._historico=[...(data._historico??[]).filter(x=>x.dia!==hoje),snap];
await writeFile(file,JSON.stringify(data,null,2));
if(failed) process.exitCode=1;
