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
const sources=[
 ["YouTube",e.YOUTUBE_API_KEY,async()=>{
   const j=await json("https://www.googleapis.com/youtube/v3/channels?part=statistics&forHandle=WelintonLive&key="+e.YOUTUBE_API_KEY);
   return Number(j.items[0].statistics.subscriberCount)}],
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
await writeFile(file,JSON.stringify(data,null,2));
if(failed) process.exitCode=1;
