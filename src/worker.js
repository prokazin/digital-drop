const IDS=[3390567,3531526,672298];
const API='https://api.digiseller.com/api/products/list2';
const VERSION='0.5.1';
function json(body,status=200){return new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}})}
export function normalize(raw){
 if(!Array.isArray(raw)){if(raw?.retval!=null&&Number(raw.retval)!==0)throw Error('UPSTREAM_API_ERROR');raw=raw?.products??raw?.product;}if(!Array.isArray(raw))throw Error('UNEXPECTED_FORMAT');
 const products=[];
 for(const p of raw){
  if(!p||!IDS.includes(Number(p.id))||products.some(x=>x.id===Number(p.id)))continue;
  const price=p.price_rub;
  if(typeof p.name!=='string'||!p.name.trim()||price==null||price===''||!Number.isFinite(Number(price))||Number(price)<0)continue;
  products.push({id:Number(p.id),name:p.name.trim().slice(0,240),price:Number(price),currency:'RUB',availability:String(p.in_stock)==='1'?'available':String(p.in_stock)==='0'?'unavailable':'unknown'});
 }
 return products;
}

const SEEDS=[3390567,3531526,672298,3245484,3300218,6048877,1440095,4841030,3693994];
const LIMIT=150;
const GROUPS=[['steam',/steam|стим/i],['playstation',/playstation|\bpsn\b|\bps plus\b/i],['xbox',/xbox|game pass/i],['blizzard',/warcraft|blizzard|battle[. ]net/i],['roblox',/roblox|роблокс|робукс/i],['apple',/itunes|app store|apple/i],['nintendo',/nintendo|eshop/i],['subscriptions',/discord nitro|spotify|geforce now/i],['games',/minecraft|fortnite|valorant|diablo|cyberpunk|helldivers/i]];
function group(name){if(/смена регион|изменение регион|аренда|общий аккаунт|аккаунт.*(продажа|готовый)|vpn|впн|обход|взлом|чит[ыа]|crack|shared account|account rental|гарант.*бан/i.test(name))return null;return GROUPS.find(g=>g[1].test(name))?.[0]||null}
function numeric(v){if(v===null||v===undefined||v===''||typeof v==='boolean')return null;const n=Number(v);return Number.isFinite(n)&&n>=0?n:null}
function item(p){const id=Number(p?.id),name=typeof p?.name==='string'?p.name.trim().slice(0,240):'',price=numeric(p?.price_rub),category=group(name);if(!Number.isSafeInteger(id)||id<1||!name||price===null||price<=0||!category)return null;const st=p.in_stock??p.is_available;return {id,name,price,currency:'RUB',category,availability:String(st)==='1'||st===true?'available':String(st)==='0'||st===false?'unavailable':'unknown',sellerId:Number.isSafeInteger(Number(p.id_seller))&&Number(p.id_seller)>0?Number(p.id_seller):null,image:'https://graph.digiseller.ru/img.ashx?id_d='+id+'&maxlength=400'}}
function rows(raw){if(raw?.retval!=null&&Number(raw.retval)!==0)throw Error('API_ERROR');const a=Array.isArray(raw)?raw:raw?.products??raw?.product;if(!Array.isArray(a))throw Error('FORMAT');return a}
async function requestJson(url,opts={}){const res=await fetch(url,{...opts,headers:{Accept:'application/json','Content-Type':'application/json'},signal:AbortSignal.timeout(6000),redirect:'error'});if(!res.ok)throw Error('HTTP_'+res.status);return res.json()}
async function lookup(ids){for(const endpoint of ['list2','list']){try{return rows(await requestJson('https://api.digiseller.com/api/products/'+endpoint+'?ids='+ids.join(',')+'&lang=ru-RU'))}catch(e){try{return rows(await requestJson('https://api.digiseller.com/api/products/'+endpoint,{method:'POST',body:JSON.stringify({ids,lang:'ru-RU'})}))}catch(e){}}}throw Error('LOOKUP_FAILED')}
async function sellerProducts(id){const q=new URLSearchParams({seller_id:String(id),category_id:'-3',page:'1',rows:'100',currency:'RUR',lang:'ru-RU'});return rows(await requestJson('https://api.digiseller.com/api/shop/products?'+q))}
async function expanded(request,ctx){const cache=globalThis.caches?.default;const key=new Request(new URL('/api/catalog-v06-cache',request.url).href);if(cache){try{const hit=await cache.match(key);if(hit)return hit}catch(e){}}
const seed=await lookup(SEEDS);const seedIds=new Set(SEEDS);const base=seed.filter(p=>seedIds.has(Number(p.id)));const sellers=[...new Set(base.map(p=>Number(p.id_seller)).filter(x=>Number.isSafeInteger(x)&&x>0))].slice(0,6);
const results=await Promise.allSettled(sellers.map(sellerProducts));const candidates=new Map();for(const p of base){const x=item(p);if(x)candidates.set(x.id,x)}
// Round-robin across sellers so one store does not crowd out the entire sample.
const lists=results.filter(x=>x.status==='fulfilled').map(x=>x.value);for(let i=0;i<100&&candidates.size<LIMIT;i++){for(const list of lists){const x=item(list[i]);if(x&&x.availability!=='unavailable'&&!candidates.has(x.id)&&candidates.size<LIMIT)candidates.set(x.id,x)}}
const ids=[...candidates.keys()];if(!ids.length)throw Error('NO_PRODUCTS');
// Refresh exact IDs via the same read-only lookup used in the successful 3-item test.
let products=[...candidates.values()],refreshFailed=false;
try{const batches=[];for(let i=0;i<ids.length;i+=50)batches.push(ids.slice(i,i+50));const fresh=(await Promise.all(batches.map(lookup))).flat();const unique=new Map();for(const p of fresh){const x=item(p);if(x&&candidates.has(x.id))unique.set(x.id,x)}if(!unique.size)throw Error('EMPTY_REFRESH');products=[...unique.values()]}catch(e){refreshFailed=true}
const body={version:'0.6',mode:'read-only-preview',source:'Digiseller',checkedAt:new Date().toISOString(),target:LIMIT,products,partial:products.length<LIMIT||refreshFailed||results.some(x=>x.status==='rejected'),sellerCatalogs:lists.length,refreshFailed};
const res=new Response(JSON.stringify(body),{headers:{'content-type':'application/json; charset=utf-8','cache-control':'public, max-age=300','x-content-type-options':'nosniff'}});if(cache&&ctx){ctx.waitUntil(cache.put(key,res.clone()).catch(()=>{}))}return res}

export default {async fetch(request,env,ctx){
 const url=new URL(request.url);
 if(url.pathname==='/api/catalog'){if(request.method!=='GET')return json({error:'Method not allowed'},405);try{return await expanded(request,ctx)}catch(e){return json({version:'0.6',error:'CATALOG_UNAVAILABLE',diagnostics:[e.message]},502)}}
 if(url.pathname!=='/api/digiseller-preview')return env.ASSETS.fetch(request);
 if(request.method!=='GET')return json({error:'Method not allowed'},405);
 const attempts=[];
 for(const method of ['GET','POST']){
  try{
   const endpoint=method==='GET'?API+'?ids='+IDS.join(',')+'&lang=ru-RU':API;
   const opts={method,headers:{Accept:'application/json','Content-Type':'application/json'},signal:AbortSignal.timeout(6000),redirect:'follow'};
   if(method==='POST')opts.body=JSON.stringify({ids:IDS,lang:'ru-RU'});
   const upstream=await fetch(endpoint,opts);
   if(!upstream.ok){attempts.push(method+': HTTP '+upstream.status);continue}
   let raw;try{raw=await upstream.json()}catch(e){attempts.push(method+': INVALID_JSON');continue}
   let products;try{products=normalize(raw)}catch(e){attempts.push(method+': '+e.message);continue}
   if(!products.length){attempts.push(method+': NO_MATCHING_PRODUCTS');continue}
   return json({version:VERSION,mode:'read-only-preview',source:'Digiseller',method,checkedAt:new Date().toISOString(),requested:IDS.length,products});
  }catch(e){attempts.push(method+': '+(e.name==='TimeoutError'||e.name==='AbortError'?'TIMEOUT':'NETWORK_ERROR'))}
 }
 return json({version:VERSION,mode:'read-only-preview',error:'Не удалось получить данные Digiseller.',diagnostics:attempts},502)
}};
