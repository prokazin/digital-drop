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
export default {async fetch(request,env){
 const url=new URL(request.url);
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
