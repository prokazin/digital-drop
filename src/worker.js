const IDS=[3390567,3531526,672298];
const API='https://api.digiseller.com/api/products/list?ids='+IDS.join(',')+'&lang=ru-RU';
function json(body,status=200){return new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}})}
export function normalize(raw){
 if(!Array.isArray(raw))throw Error('Unexpected catalog response');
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
 try{
 const upstream=await fetch(API,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(8000),redirect:'error',cf:{cacheTtl:120,cacheEverything:true}});
 if(!upstream.ok)throw Error('Upstream HTTP error');
 const products=normalize(await upstream.json());
 if(!products.length)throw Error('No matching products');
 return json({mode:'read-only-preview',source:'Digiseller',checkedAt:new Date().toISOString(),requested:IDS.length,products});
 }catch(e){return json({mode:'read-only-preview',error:'Не удалось получить данные Digiseller. Повторите попытку позже.'},502)}
}};
