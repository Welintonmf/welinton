import {scryptSync,createHash,createCipheriv,createDecipheriv,randomBytes} from "node:crypto";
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
  const all=async(path,q)=>{const out=[];let pageToken="";do{const p=await api(path,{...q,maxResults:50,pageToken});out.push(...p.items);pageToken=p.nextPageToken??""}while(pageToken);return out};
  const c=(await api("channels",{part:"statistics",forHandle:"WelintonLive"})).items[0];
  const cur=JSON.parse(await readFile("curadoria.json","utf8").catch(x=>{if(x.code==="ENOENT")return"{}";throw x}));
  const thumb=t=>(t.maxres??t.high??t.medium??t.default)?.url;
  // Listas geradas pelo YouTube para as abas do canal: Vídeos (UULF), Ao vivo (UULV) e Shorts (UUSH)
  const tipo=new Map();
  for(const [prefix,tab] of [["UULF","video"],["UUSH","short"],["UULV","live"]]){
    const items=await all("playlistItems",{part:"contentDetails",playlistId:prefix+c.id.slice(2)}).catch(x=>{if(x.message.startsWith("HTTP 404"))return[];throw x});
    console.log("Aba "+tab+": "+items.length);
    for(const i of items) tipo.set(i.contentDetails.videoId,tab);
  }
  if(!tipo.size) throw new Error("nenhuma aba do canal retornou conteúdo");
  const ids=[...tipo.keys()],list=[];
  for(let i=0;i<ids.length;i+=50){
    const v=await api("videos",{part:"snippet,statistics,status",id:ids.slice(i,i+50).join(",")});
    for(const x of v.items){
      if(x.status.privacyStatus!=="public"||x.snippet.liveBroadcastContent==="upcoming"||cur.ocultar?.includes(x.id))continue;
      list.push({id:x.id,tab:cur.tipo?.[x.id]??tipo.get(x.id),title:x.snippet.title,date:x.snippet.publishedAt,views:Number(x.statistics.viewCount??0),likes:x.statistics.likeCount==null?undefined:Number(x.statistics.likeCount),url:"https://www.youtube.com/watch?v="+x.id,thumb:thumb(x.snippet.thumbnails)});
    }
  }
  const pl=await all("playlists",{part:"snippet,contentDetails,status",channelId:c.id});
  // Fica de fora: a playlist de envio para reacts e as que só têm vídeos privados ou removidos
  const limpa=t=>t.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase();
  data._playlists=[];
  for(const p of pl){
    if(p.status.privacyStatus!=="public"||cur.ocultarPlaylists?.includes(p.id)||limpa(p.snippet.title).includes("videos para react"))continue;
    const itens=await all("playlistItems",{part:"status",playlistId:p.id}).catch(x=>{if(x.message.startsWith("HTTP 404"))return[];throw x});
    const n=itens.filter(i=>["public","unlisted"].includes(i.status?.privacyStatus)).length;
    if(!n){console.log("Playlist ignorada (sem vídeos visíveis): "+p.snippet.title);continue}
    data._playlists.push({title:p.snippet.title,n,thumb:thumb(p.snippet.thumbnails),url:"https://www.youtube.com/playlist?list="+p.id});
  }
  data._conteudo=list.sort((a,b)=>b.views-a.views);
  console.log("Publicações: "+list.length+", playlists: "+data._playlists.length);
  if(e.YT_REFRESH_TOKEN) try{
    const t=await json("https://oauth2.googleapis.com/token",{method:"POST",body:new URLSearchParams({client_id:e.YT_CLIENT_ID,client_secret:e.YT_CLIENT_SECRET,refresh_token:e.YT_REFRESH_TOKEN,grant_type:"refresh_token"})});
    const rep=q=>json("https://youtubeanalytics.googleapis.com/v2/reports?"+new URLSearchParams({ids:"channel=="+c.id,metrics:"views",...q}),{headers:{Authorization:"Bearer "+t.access_token}});
    const d=new Date(),dia=x=>new Date(x).toISOString().slice(0,10);
    const mes=await rep({dimensions:"month",startDate:"2015-01-01",endDate:dia(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()-1,1))});
    const ult=await rep({startDate:dia(Date.now()-30*864e5),endDate:dia(Date.now()-864e5)});
    (data._metricas??={}).YouTube={meses:Object.fromEntries(mes.rows??[]),d30:ult.rows?.[0]?.[0],at:new Date().toISOString()};
    try{
      const per={startDate:dia(Date.now()-365*864e5),endDate:dia(Date.now()-864e5)};
      const ds=(await rep({...per,metrics:"viewerPercentage",dimensions:"ageGroup,gender"})).rows??[],ps=(await rep({...per,dimensions:"country",sort:"-views",maxResults:"200"})).rows??[];
      const idade={},sexo={},G={female:"F",male:"M"};
      for(const [a,g,v] of ds){const i=a.replace("age","").replace("65-","65+");idade[i]=(idade[i]??0)+v;sexo[G[g]??"U"]=(sexo[G[g]??"U"]??0)+v}
      const out={};if(ds.length){out.idade=pct(idade);out.sexo=pct(sexo)}if(ps.length)out.pais=pct(Object.fromEntries(ps));
      (data._publico??={}).YouTube=out;
    }catch(x){console.log("::warning::YouTube público: "+x.message)}
    console.log("YouTube Analytics: "+(mes.rows?.length??0)+" meses");
  }catch(x){console.log("::warning::YouTube Analytics: "+x.message)}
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
const IG_IDS={welintonpro:"17841472586992526",welintonofc:"17841440569227986"};
// Visualizações do Instagram: soma das publicações, últimos 30 dias e meses completos
async function igStats(root,host,token,key){
  const get=(url,q)=>json(url+"?"+new URLSearchParams({...q,access_token:token}));
  const m=((data._metricas??={})[key]??={});m.meses??={};
  const views=async(since,until)=>{let n=0;for(let a=since;a<until;a+=30*86400){
    const j=await get(root+"/insights",{metric:"views",period:"day",metric_type:"total_value",since:a,until:Math.min(a+30*86400,until)});
    const v=j.data?.[0]?.total_value?.value;if(v==null) throw new Error("sem dados");n+=v}return n};
  const aviso=(o,x)=>console.log("::warning::"+key+" ("+o+"): "+x.message.split(token).join("***"));
  const now=Math.floor(Date.now()/1000),d=new Date();
  try{m.d30=await views(now-30*86400,now);m.at=new Date().toISOString()}catch(x){delete m.d30;aviso("30 dias",x)}
  for(let i=1;i<=11;i++){
    const ini=Date.UTC(d.getUTCFullYear(),d.getUTCMonth()-i,1),fim=Date.UTC(d.getUTCFullYear(),d.getUTCMonth()-i+1,1),mes=new Date(ini).toISOString().slice(0,7);
    if(mes in m.meses) continue;
    try{m.meses[mes]=await views(ini/1000,fim/1000)}catch(x){aviso(mes,x);break}
  }
  const hoje=d.toISOString().slice(0,10);
  if(m.totalDia===hoje&&m.posts) return;
  try{
    let ids=[],after="";
    do{const p=await get(root+"/media",{fields:"id,media_type,media_product_type,caption,permalink,timestamp,like_count,thumbnail_url,media_url",limit:100,...(after&&{after})});ids.push(...p.data);after=p.paging?.next?p.paging.cursors.after:""}while(after&&ids.length<300);
    let soma=0,n=0;const posts=[];
    for(let i=0;i<ids.length;i+=10) await Promise.all(ids.slice(i,i+10).map(async o=>{const id=o.id,post={id,conta:key,reel:o.media_product_type==="REELS"||o.media_type==="VIDEO",title:(o.caption??"").slice(0,90),url:o.permalink,date:o.timestamp,likes:o.like_count,thumb:o.thumbnail_url??o.media_url};posts.push(post);
      try{const r=(await get(host+id+"/insights",{metric:"views"})).data?.[0];const v=r?.total_value?.value??r?.values?.[0]?.value;if(v!=null){soma+=v;n++;post.views=v}}catch{}
    }));
    const reels=posts.filter(x=>x.reel).sort((a,b)=>(b.views??-1)-(a.views??-1)).slice(0,90);
    const fotos=key==="Instagram Welinton"?posts.filter(x=>!x.reel).sort((a,b)=>b.date.localeCompare(a.date)):[];
    m.posts=[...reels,...fotos];
    if(n){m.total=soma;m.n=n;m.totalDia=hoje}
    console.log(key+": "+n+" de "+ids.length+" publicações com visualizações");
  }catch(x){aviso("publicações",x)}
}
const pct=o=>{const t=Object.values(o).reduce((a,b)=>a+b,0);return t?Object.fromEntries(Object.entries(o).map(([k,v])=>[k,Math.round(v/t*1000)/10])):{}};
async function igPublico(root,token,key){
  const out={};
  for(const [nome,breakdown] of [["pais","country"],["sexo","gender"],["idade","age"]]) try{
    const j=await json(root+"/insights?"+new URLSearchParams({metric:"follower_demographics",period:"lifetime",metric_type:"total_value",breakdown,access_token:token}));
    const r=j.data?.[0]?.total_value?.breakdowns?.[0]?.results??[];
    if(r.length) out[nome]=pct(Object.fromEntries(r.map(x=>[x.dimension_values[0],x.value])));
  }catch(x){console.log("::warning::"+key+" público ("+nome+"): "+x.message.split(token).join("***"))}
  if(Object.keys(out).length) (data._publico??={})[key]=out;
}
const instagramApi=(user,token)=>async()=>{
  // O formato do token depende da tela da Meta: tenta os dois endereços oficiais
  const q="?fields=username,followers_count&access_token="+encodeURIComponent(token),falhas=[];
  for(const [nome,url] of [["graph.instagram.com","https://graph.instagram.com/me"],["graph.facebook.com","https://graph.facebook.com/"+IG_IDS[user]]]){
    try{
      const j=await json(url+q);
      if(j.username?.toLowerCase()!==user) throw new Error("o token é de outra conta");
      if(!Number.isInteger(j.followers_count)) throw new Error("followers_count ausente");
      console.log(user+": lido por "+nome);
      await igStats(url.replace(/\/$/,""),"https://"+nome+"/",token,user==="welintonpro"?"Instagram Welinton":"Instagram Welinton Live");
      await igPublico(url.replace(/\/$/,""),token,user==="welintonpro"?"Instagram Welinton":"Instagram Welinton Live");
      return {n:j.followers_count,aprox:false};
    }catch(x){falhas.push(nome+": "+x.message.split(token).join("***"))}
  }
  throw new Error(falhas.join(" | "));
};
const ttOficial=!!(e.TT_CLIENT_KEY&&e.TT_CLIENT_SECRET&&(e.TT_REFRESH_TOKEN||data._tt));
// TikTok oficial. A autorização fica criptografada no dados.json; a chave é o segredo do app.
async function tiktokApi(){
  const key=scryptSync(e.TT_CLIENT_SECRET,"tiktok",32),marca=createHash("sha256").update(e.TT_REFRESH_TOKEN??"").digest("hex").slice(0,16);
  const abrir=s=>{const b=Buffer.from(s,"base64"),d=createDecipheriv("aes-256-gcm",key,b.subarray(0,12));d.setAuthTag(b.subarray(12,28));return Buffer.concat([d.update(b.subarray(28)),d.final()]).toString()};
  const fechar=s=>{const iv=randomBytes(12),c=createCipheriv("aes-256-gcm",key,iv),x=Buffer.concat([c.update(s),c.final()]);return Buffer.concat([iv,c.getAuthTag(),x]).toString("base64")};
  const novo=e.TT_REFRESH_TOKEN&&data._tt?.marca!==marca;
  let codigo=(e.TT_REFRESH_TOKEN??"").replace(/\s/g,"");
  if(codigo.includes("code=")) codigo=new URLSearchParams(codigo.slice(codigo.indexOf("?")+1)).get("code")??codigo;
  else if(codigo.includes("%")) try{codigo=decodeURIComponent(codigo)}catch{}
  if(novo){
    console.log("TikTok: trocando código novo, "+codigo.length+" caracteres");
    if(codigo===e.TT_CLIENT_KEY.trim()||codigo===e.TT_CLIENT_SECRET.trim()) throw new Error("o segredo TT_REFRESH_TOKEN contém a chave do app, e não o código");
    if(codigo.length<30) throw new Error("código curto demais, copie pelo botão da página tiktok.html");
  }
  const grant=novo?{grant_type:"authorization_code",code:codigo,redirect_uri:"https://welintonmf.github.io/welinton/tiktok.html"}:{grant_type:"refresh_token",refresh_token:abrir(data._tt.token)};
  const t=await json("https://open.tiktokapis.com/v2/oauth/token/",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({client_key:e.TT_CLIENT_KEY.trim(),client_secret:e.TT_CLIENT_SECRET.trim(),...grant}).toString()});
  data._tt={marca:novo?marca:data._tt.marca,token:fechar(t.refresh_token)};
  const auth={Authorization:"Bearer "+t.access_token};
  const u=(await json("https://open.tiktokapis.com/v2/user/info/?fields=follower_count",{headers:auth})).data.user;
  try{
    const posts=[];let cursor,mais=true;
    while(mais&&posts.length<500){
      const r=(await json("https://open.tiktokapis.com/v2/video/list/?fields=id,title,video_description,cover_image_url,share_url,view_count,like_count,create_time",{method:"POST",headers:{...auth,"Content-Type":"application/json"},body:JSON.stringify({max_count:20,cursor})})).data;
      for(const v of r.videos) posts.push({id:"tt"+v.id,p:"tiktok",reel:true,title:(v.title||v.video_description||"").slice(0,90),url:v.share_url,thumb:v.cover_image_url,views:v.view_count,likes:v.like_count,date:new Date(v.create_time*1000).toISOString()});
      mais=r.has_more;cursor=r.cursor;
    }
    console.log("TikTok: "+posts.length+" vídeos");
    if(posts.length)(data._metricas??={}).TikTok={total:posts.reduce((s,x)=>s+(x.views??0),0),n:posts.length,posts:posts.sort((a,b)=>b.views-a.views).slice(0,90),at:new Date().toISOString()};
  }catch(x){console.log("::warning::TikTok vídeos: "+x.message)}
  return {n:u.follower_count,aprox:false};
}
const sources=[
 ["YouTube",e.YOUTUBE_API_KEY,youtube],
 ["Instagram Welinton",true,e.IG_PRO_TOKEN?instagramApi("welintonpro",e.IG_PRO_TOKEN):instagram("welintonpro"),true],
 ["Instagram Welinton Live",true,e.IG_LIVE_TOKEN?instagramApi("welintonofc",e.IG_LIVE_TOKEN):instagram("welintonofc"),true],
 ["TikTok",true,ttOficial?tiktokApi:tiktok("welintongod"),true]
];
let failed=false;
const dia=new Date().toISOString().slice(0,10);
data._tentativas??={};data._erros??={};
if(e.IG_PRO_TOKEN) delete data._tentativas["Instagram Welinton"];
if(e.IG_LIVE_TOKEN) delete data._tentativas["Instagram Welinton Live"];
// A trava de variação vale só para leitura de página; o dado da API oficial é aceito
const oficial={"Instagram Welinton":!!e.IG_PRO_TOKEN,"Instagram Welinton Live":!!e.IG_LIVE_TOKEN,TikTok:ttOficial};
if(ttOficial) delete data._tentativas.TikTok;
for(const [name,secret,get,daily] of sources){
  if(daily&&data._tentativas[name]===dia){console.log(name+": já consultado hoje");continue}
  if(daily) data._tentativas[name]=dia;
  if(!secret){console.log(name+": sem credencial, ignorado");continue}
  try{
    const res=await get(),n=daily?res.n:res;
    const old=data[name]?.followers;
    if(daily&&(n<0||(!oficial[name]&&old&&Math.abs(n-old)/old>0.5))) throw new Error("valor suspeito ("+n+", anterior "+old+")");
    if(!Number.isFinite(n)) throw new Error("resposta sem número");
    if(daily&&res.aprox&&old&&Math.abs(n-old)<=n*0.01){console.log(name+": página só mostra valor abreviado ("+n+"), mantido o exato "+old+" com a data anterior");continue}
    data[name]={followers:n,at:new Date().toISOString(),...(res.aprox&&{aprox:true})};
    delete data._erros[name];
    console.log(name+": "+n);
  }catch(err){failed=true;data._erros[name]={erro:err.message,em:new Date().toISOString()};console.log("::error::"+name+": "+err.message+" (último valor mantido)")}
}
const hoje=new Date().toISOString().slice(0,10),snap={dia:hoje,youtube:data.YouTube?.followers,views:data._yt?.views,tt:data._metricas?.TikTok?.total};
data._historico=[...(data._historico??[]).filter(x=>x.dia!==hoje),snap];
// Cadastros manuais do TikTok: capa e título pelo oEmbed oficial
const dest=JSON.parse(await readFile("site/destaques.json","utf8").catch(()=>"{}"));
data._oembed??={};
for(const x of dest.manuais??[]) if(x.url?.startsWith("https://www.tiktok.com/")) try{
  const j=await json("https://www.tiktok.com/oembed?url="+encodeURIComponent(x.url));
  data._oembed[x.url]={thumb:j.thumbnail_url,title:j.title};
}catch(err){console.log("::warning::oEmbed TikTok: "+err.message)}
await writeFile(file,JSON.stringify(data,null,2));
if(failed) process.exitCode=1;
