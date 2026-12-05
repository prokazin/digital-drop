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

const SEEDS=[3390567,3531526,672298,3245484,3300218,6048877,1440095,4841030,3693994,3427397];
const LIMIT=150;
const GROUPS=[['steam',/steam|стим/i],['playstation',/playstation|\bpsn\b|\bps plus\b/i],['xbox',/xbox|game pass/i],['blizzard',/warcraft|blizzard|battle[. ]net/i],['roblox',/roblox|роблокс|робукс/i],['apple',/itunes|app store|apple/i],['nintendo',/nintendo|eshop/i],['subscriptions',/discord nitro|spotify|geforce now/i],['games',/minecraft|fortnite|valorant|diablo|cyberpunk|helldivers/i]];
function group(name){if(/смена регион|изменение регион|аренда|общий аккаунт|аккаунт.*(продажа|готовый)|vpn|впн|обход|взлом|чит[ыа]|crack|shared account|account rental|гарант.*бан/i.test(name))return null;return GROUPS.find(g=>g[1].test(name))?.[0]||null}
function numeric(v){if(v===null||v===undefined||v===''||typeof v==='boolean')return null;const n=Number(v);return Number.isFinite(n)&&n>=0?n:null}
function item(p){const id=Number(p?.id),name=typeof p?.name==='string'?p.name.trim().slice(0,240):'',price=numeric(p?.price_rub),category=group(name);if(!Number.isSafeInteger(id)||id<1||!name||price===null||price<=0||!category)return null;const st=p.in_stock??p.is_available;return {id,name,price,currency:'RUB',category,availability:String(st)==='1'||st===true?'available':String(st)==='0'||st===false?'unavailable':'unknown',sellerId:Number.isSafeInteger(Number(p.id_seller))&&Number(p.id_seller)>0?Number(p.id_seller):null,image:'https://graph.digiseller.ru/img.ashx?id_d='+id+'&maxlength=400'}}
function rows(raw){if(raw?.retval!=null&&Number(raw.retval)!==0)throw Error('API_ERROR');const a=Array.isArray(raw)?raw:raw?.products??raw?.product;if(!Array.isArray(a))throw Error('FORMAT');return a}
async function requestJson(url,opts={}){const res=await fetch(url,{...opts,headers:{Accept:'application/json','Content-Type':'application/json'},signal:AbortSignal.timeout(6000),redirect:'follow'});if(!res.ok)throw Error('HTTP_'+res.status);return res.json()}
async function lookup(ids){
 const errors=[];
 for(const method of ['GET','POST']){
  try{const endpoint=method==='GET'?API+'?ids='+ids.join(',')+'&lang=ru-RU':API;
   const opts=method==='POST'?{method,body:JSON.stringify({ids,lang:'ru-RU'})}:{method};
   const result=rows(await requestJson(endpoint,opts));const allowed=new Set(ids);
   const matched=result.filter(p=>allowed.has(Number(p?.id)));
   if(matched.length)return matched;errors.push(method+':EMPTY');
  }catch(e){errors.push(method+':'+(e.name==='TimeoutError'||e.name==='AbortError'?'TIMEOUT':/^HTTP_\d+$|^FORMAT$|^API_ERROR$/.test(e.message)?e.message:'NETWORK_OR_PARSE'))}
 }
 throw Error('LOOKUP '+errors.join(','));
}
async function sellerProducts(id,category){const q=new URLSearchParams({seller_id:String(id),category_id:String(category),page:'1',rows:'100',currency:'RUR',lang:'ru-RU'});return rows(await requestJson('https://api.digiseller.com/api/shop/products?'+q))}
async function sellerCategories(id){
 const raw=await requestJson('https://api.digiseller.com/api/categories?seller_id='+id+'&category_id=0&lang=ru-RU');
 if(Number(raw?.retval)!==0||!Array.isArray(raw.category))throw Error('CATEGORY_FORMAT');
 const found=new Map();
 function walk(node,depth=0){if(!node||depth>5)return;if(Array.isArray(node)){for(const n of node)walk(n,depth+1);return}if(typeof node!=='object')return;
 const category=Number(node.id),name=typeof node.name==='string'?node.name:'';if(Number.isSafeInteger(category)&&category>0&&name)found.set(category,{category,name});
 if(node.sub)walk(node.sub,depth+1);
 }
 walk(raw.category);
 return [...found.values()].filter(x=>group(x.name)||/игры|подписки|подарочн|gift card|game/i.test(x.name)).slice(0,3).map(x=>x.category);
}
async function expanded(request,ctx){
 const diagnostics=[];let cache=null,key=null;
 try{cache=globalThis.caches?.default;key=new Request(new URL('/api/catalog-v062-cache',request.url).href);if(cache){const hit=await cache.match(key);if(hit)return hit}}catch(e){cache=null}
 const batches=[IDS,SEEDS.slice(3,6),SEEDS.slice(6,9),SEEDS.slice(9)].filter(x=>x.length);
 const settled=await Promise.allSettled(batches.map(lookup));
 const base=settled.flatMap((v,i)=>{if(v.status==='fulfilled')return v.value;diagnostics.push('seed '+(i+1)+': '+v.reason.message);return []});
 const candidates=new Map();
 for(const p of base){const x=item(p);if(x)candidates.set(x.id,x)}
 if(!candidates.size)throw Error('NO_PRODUCTS; '+diagnostics.join(' / '));
 // Base prices are already from the exact product lookup. Never discard them if discovery fails.
 const sellers=[...new Set(base.map(p=>Number(p.id_seller??p.seller_id??p.seller?.id)).filter(x=>Number.isSafeInteger(x)&&x>0))].slice(0,4);
 const catResults=await Promise.allSettled(sellers.map(sellerCategories));
 const jobs=sellers.flatMap((id,i)=>{const v=catResults[i];if(v.status==='rejected')diagnostics.push('categories '+(i+1)+': UNAVAILABLE');return [...new Set([0,-3,...(v.status==='fulfilled'?v.value:[])])].map(category=>({id,category}))});
 // Bound outgoing requests, and prioritize category lists rather than promotional labels.
 const selected=jobs.filter(j=>j.category>0).concat(jobs.filter(j=>j.category<=0)).slice(0,16);
 const results=await Promise.allSettled(selected.map(j=>sellerProducts(j.id,j.category)));
 const lists=results.flatMap((v,i)=>{if(v.status==='fulfilled')return [v.value];diagnostics.push('catalog '+(i+1)+': UNAVAILABLE');return []});
 const discovered=new Set();
 for(let i=0;i<100&&discovered.size<LIMIT-candidates.size;i++){for(const list of lists){const p=list[i];if(!p)continue;const id=Number(p.id??p.id_d??p.product_id);if(Number.isSafeInteger(id)&&id>0&&group(String(p.name||''))&&!candidates.has(id)&&discovered.size<LIMIT-candidates.size)discovered.add(id)}}
 const ids=[...discovered],chunks=[];for(let i=0;i<ids.length;i+=50)chunks.push(ids.slice(i,i+50));
 const fresh=await Promise.allSettled(chunks.map(lookup));
 fresh.forEach((v,i)=>{if(v.status==='fulfilled'){for(const p of v.value){const x=item(p);if(x&&discovered.has(x.id)&&candidates.size<LIMIT)candidates.set(x.id,x)}}else diagnostics.push('refresh '+(i+1)+': '+v.reason.message)});
 const products=[...candidates.values()];
 const body={version:'0.6',revision:'0.6.2',mode:'read-only-preview',source:'Digiseller',checkedAt:new Date().toISOString(),target:LIMIT,products,partial:products.length<LIMIT,sellerCatalogs:lists.length,diagnostics};
 const res=new Response(JSON.stringify(body),{headers:{'content-type':'application/json; charset=utf-8','cache-control':'public, max-age=120','x-content-type-options':'nosniff'}});
 if(cache&&ctx?.waitUntil){try{ctx.waitUntil(cache.put(key,res.clone()).catch(()=>{}))}catch(e){}}
 return res;
}

export default {async fetch(request,env,ctx){
 const url=new URL(request.url);
 if(url.pathname==='/api/catalog'){if(request.method!=='GET')return json({error:'Method not allowed'},405);try{return await expanded(request,ctx)}catch(e){return json({version:'0.6',error:'CATALOG_UNAVAILABLE',diagnostics:[String(e.message).slice(0,400)],revision:'0.6.2'},502)}}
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
