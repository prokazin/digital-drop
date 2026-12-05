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
const LIMIT=500;
const SNAPSHOT_KEY='catalog-v09';
const GROUPS=[['steam',/steam|стим/i],['playstation',/playstation|\bpsn\b|\bps plus\b/i],['xbox',/xbox|game pass/i],['blizzard',/warcraft|blizzard|battle[. ]net/i],['roblox',/roblox|роблокс|робукс/i],['apple',/itunes|app store|apple/i],['nintendo',/nintendo|eshop/i],['subscriptions',/discord nitro|spotify|geforce now/i],['games',/minecraft|fortnite|valorant|diablo|cyberpunk|helldivers/i]];
function group(name){if(/смена регион|изменение регион|аренда|общий аккаунт|аккаунт.*(продажа|готовый)|vpn|впн|обход|взлом|чит[ыа]|crack|shared account|account rental|гарант.*бан/i.test(name))return null;return GROUPS.find(g=>g[1].test(name))?.[0]||null}
function numeric(v){if(v===null||v===undefined||v===''||typeof v==='boolean')return null;const n=Number(v);return Number.isFinite(n)&&n>=0?n:null}
function item(p){const id=Number(p?.id),name=typeof p?.name==='string'?p.name.trim().slice(0,240):'',price=numeric(p?.price_rub),category=group(name);if(!Number.isSafeInteger(id)||id<1||!name||price===null||price<=0||!category)return null;const st=p.in_stock??p.is_available;return {id,name,price,currency:'RUB',category,availability:String(st)==='1'||st===true?'available':String(st)==='0'||st===false?'unavailable':'unknown',sellerId:Number.isSafeInteger(Number(p.id_seller??p.seller_id??p.seller?.id))&&Number(p.id_seller??p.seller_id??p.seller?.id)>0?Number(p.id_seller??p.seller_id??p.seller?.id):null,image:'https://graph.digiseller.ru/img.ashx?id_d='+id+'&maxlength=400'}}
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
async function sellerProducts(id,category,page=1){const q=new URLSearchParams({seller_id:String(id),category_id:String(category),page:String(page),rows:'100',currency:'RUR',lang:'ru-RU'});return rows(await requestJson('https://api.digiseller.com/api/shop/products?'+q))}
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
async function expanded(request,ctx,env={},scheduled=false){
 if(!scheduled&&env.CATALOG_KV){try{const snapshot=await env.CATALOG_KV.get(SNAPSHOT_KEY,'json');if(snapshot?.mode==='read-only-preview'&&Array.isArray(snapshot.products)&&snapshot.products.length&&Number.isFinite(Date.parse(snapshot.checkedAt))){return json({...snapshot,syncMode:'scheduled-kv',stale:Date.now()-Date.parse(snapshot.checkedAt)>3600000})}}catch(e){}}
 const cap=scheduled?LIMIT:150;
 const diagnostics=[];let cache=null,key=null;
 try{cache=scheduled?null:globalThis.caches?.default;key=new Request(new URL('/api/catalog-v090-cache',request.url).href);if(cache){const hit=await cache.match(key);if(hit)return hit}}catch(e){cache=null}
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
 const ordered=jobs.filter(j=>j.category>0).concat(jobs.filter(j=>j.category<=0));
 const selected=scheduled?ordered.slice(0,8).flatMap(j=>[1,2].map(page=>({...j,page}))).slice(0,12):ordered.slice(0,12);
 const results=await Promise.allSettled(selected.map(j=>sellerProducts(j.id,j.category,j.page||1)));
 const lists=results.flatMap((v,i)=>{if(v.status==='fulfilled')return [v.value];diagnostics.push('catalog '+(i+1)+': UNAVAILABLE');return []});
 const discovered=new Set(),commissions=new Map();
 for(const list of lists){for(const p of list){const id=Number(p?.id);const rate=percent(p?.partner_comiss);if(Number.isSafeInteger(id)&&id>0&&rate!==null)commissions.set(id,rate)}}
 for(let i=0;i<100&&discovered.size<cap-candidates.size;i++){for(const list of lists){const p=list[i];if(!p)continue;const id=Number(p.id??p.id_d??p.product_id);if(Number.isSafeInteger(id)&&id>0&&group(String(p.name||''))&&!candidates.has(id)&&discovered.size<cap-candidates.size)discovered.add(id)}}
 const ids=[...discovered],chunks=[];for(let i=0;i<ids.length;i+=50)chunks.push(ids.slice(i,i+50));
 const fresh=await Promise.allSettled(chunks.map(lookup));
 fresh.forEach((v,i)=>{if(v.status==='fulfilled'){for(const p of v.value){const x=item(p);if(x&&discovered.has(x.id)&&candidates.size<cap)candidates.set(x.id,x)}}else diagnostics.push('refresh '+(i+1)+': '+v.reason.message)});
 const products=[...candidates.values()].filter(p=>p.availability!=='unavailable').map(p=>({...p,commissionPercent:commissions.get(p.id)??null,commissionSource:commissions.has(p.id)?'catalog-base':null}));
 if(!products.length)throw Error('NO_AVAILABLE_PRODUCTS');
 const body={version:'0.6',revision:'0.9',mode:'read-only-preview',source:'Digiseller',checkedAt:new Date().toISOString(),target:LIMIT,products,partial:products.length<LIMIT,sellerCatalogs:lists.length,diagnostics,syncMode:scheduled?'scheduled-kv':'live-fallback'};
 const res=new Response(JSON.stringify(body),{headers:{'content-type':'application/json; charset=utf-8','cache-control':'public, max-age=120','x-content-type-options':'nosniff'}});
 if(cache&&ctx?.waitUntil){try{ctx.waitUntil(cache.put(key,res.clone()).catch(()=>{}))}catch(e){}}
 return res;
}


function clean(v,max=4000){return typeof v==='string'?v.replace(/<[^>]*>/g,' ').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').trim().slice(0,max):''}
function percent(v){const n=numeric(v);return n!==null&&n<=100?n:null}
function visibleCount(v,hidden){return String(hidden)==='0'?numeric(v):null}
function detailData(raw,id){
 const p=raw?.product;
 if(Number(raw?.retval)!==0||Number(p?.id)!==id||!group(clean(p?.name,240)))throw Error('DETAIL_UNAVAILABLE');
 const st=p.statistics||{},good=visibleCount(st.good_reviews,st.good_reviews_hidden),bad=visibleCount(st.bad_reviews,st.bad_reviews_hidden);
 return {id,commissionPercent:percent(p.agency_fee),name:clean(p.name,240),description:clean(p.info,12000),additional:clean(p.add_info,4000),seller:{id:Number.isSafeInteger(Number(p.seller?.id))&&Number(p.seller.id)>0?Number(p.seller.id):null,name:clean(p.seller?.name,160),rating:p.seller?.rating==null?null:(Number.isFinite(Number(p.seller.rating))?Number(p.seller.rating):null)},statistics:{good,bad,sales:visibleCount(st.sales,st.sales_hidden),refunds:visibleCount(st.refunds,st.refunds_hidden),positivePercent:good!==null&&bad!==null&&good+bad>0?Math.min(bad>0?99.99:100,Math.round(good/(good+bad)*10000)/100):null},options:Array.isArray(p.options)?p.options.slice(0,20).map(o=>({label:clean(o.label,150),required:String(o.required)==='1',variants:Array.isArray(o.variants)?o.variants.filter(v=>String(v.visible)!=='0').slice(0,25).map(v=>clean(v.text,100)).filter(Boolean):[]})).filter(o=>o.label):[],checkedAt:new Date().toISOString()};
}
async function sellerRating(id,env,lang){
 const uid=env?.DIGISELLER_PARTNER_UID;if(typeof uid!=='string'||!/^[a-zA-Z0-9-]{8,100}$/.test(uid)||!id)return null;
 try{
  const body='<digiseller.request><guid_agent>'+uid+'</guid_agent><lang>'+lang+'</lang><id_seller>'+id+'</id_seller></digiseller.request>';
  const res=await fetch('https://plati.io/xml/seller_info.asp',{method:'POST',headers:{'Content-Type':'text/xml; charset=utf-8',Accept:'text/xml'},body,signal:AbortSignal.timeout(5000),redirect:'error'});
  if(!res.ok)return null;const xml=await res.text();if(xml.length>250000)return null;
  const get=(s,k)=>s.match(new RegExp('<'+k+'\\s*>\\s*([^<]+?)\\s*</'+k+'\\s*>','i'))?.[1];
  if(get(xml,'retval')!=='0'||Number(get(xml,'id_seller'))!==id)return null;
  const stats=xml.match(/<statistics\b[^>]*>([\s\S]*?)<\/statistics>/i)?.[1];const value=stats&&get(stats,'rating');
  return value&&Number.isFinite(Number(value))?Number(value):null;
 }catch(e){return null}
}
async function details(id,lang='ru-RU',env){const raw=await requestJson('https://api.digiseller.com/api/products/'+id+'/data?currency=RUB&format=json&lang='+lang);const d=detailData(raw,id);if(d.seller.rating===null)d.seller.rating=await sellerRating(d.seller.id,env,lang);return d}
function secure(body,status=200,headers={}){return new Response(body,{status,headers:{'cache-control':'private, no-store, max-age=0','x-content-type-options':'nosniff','x-frame-options':'DENY','referrer-policy':'no-referrer','content-security-policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",...headers}})}
function htmlEsc(v){return String(v??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
async function adminAuthorized(request,env){
 if(typeof env.ADMIN_PASSWORD!=='string'||env.ADMIN_PASSWORD.length<32)return false;
 const a=request.headers.get('authorization')||'';if(!a.startsWith('Basic ')||a.length>2048)return false;
 let decoded;try{decoded=atob(a.slice(6))}catch(e){return false}
 const enc=new TextEncoder();const hashes=await Promise.all([decoded,'admin:'+env.ADMIN_PASSWORD].map(v=>crypto.subtle.digest('SHA-256',enc.encode(v))));const x=new Uint8Array(hashes[0]),y=new Uint8Array(hashes[1]);let diff=0;for(let i=0;i<x.length;i++)diff|=x[i]^y[i];return diff===0;
}

function scenario(p,qty){return p.commissionPercent==null?null:Math.round(p.price*p.commissionPercent/100*qty*100)/100}
function selectAdmin(items,filters,ratings){
 return items.filter(p=>(!filters.q||p.name.toLowerCase().includes(filters.q.toLowerCase())||String(p.id)===filters.q)&&(filters.cat==='all'||p.category===filters.cat)&&(filters.stock==='all'||p.availability===filters.stock)&&(filters.min===null||p.commissionPercent!=null&&p.commissionPercent>=filters.min)&&(filters.rating===null||ratings.get(p.sellerId)!=null&&ratings.get(p.sellerId)>=filters.rating)).sort((a,b)=>{
 const v=p=>filters.sort==='price'?p.price:filters.sort==='rating'?(ratings.get(p.sellerId)??-Infinity):filters.sort==='rate'?(p.commissionPercent??-1):(scenario(p,1)??-1);
 return (v(b)-v(a))||a.id-b.id;
 });
}
async function adminPage(request,env,ctx){
 if(typeof env.ADMIN_PASSWORD!=='string'||env.ADMIN_PASSWORD.length<32)return secure('Панель закрыта. Настройте ADMIN_PASSWORD в Cloudflare Secrets (минимум 32 случайных символа).',503,{'content-type':'text/plain; charset=utf-8'});
 if(!await adminAuthorized(request,env))return secure('Требуется авторизация.',401,{'content-type':'text/plain; charset=utf-8','www-authenticate':'Basic realm="Digital Drop admin", charset="UTF-8"'});
 if(request.method!=='GET')return secure('Method not allowed',405);
 let catalog;try{catalog=await (await expanded(request,ctx,env)).json()}catch(e){return secure('Каталог временно недоступен.',502,{'content-type':'text/plain; charset=utf-8'})}
 const items=Array.isArray(catalog.products)?catalog.products:[],url=new URL(request.url),sp=url.searchParams;
 const num=(key,fn=numeric)=>{const v=sp.get(key);return v===null||v===''?null:fn(v)};
 const categories=['all',...GROUPS.map(g=>g[0])],cat=categories.includes(sp.get('cat'))?sp.get('cat'):'all',stocks=['all','available','unavailable','unknown'],stock=stocks.includes(sp.get('stock'))?sp.get('stock'):'all';
 const sort=['amount','rate','rating','price'].includes(sp.get('sort'))?sp.get('sort'):'amount',ratingValue=sp.get('rating'),rating=ratingValue!==null&&ratingValue.trim()!==''&&Number.isFinite(Number(ratingValue))?Number(ratingValue):null;
 const filters={q:(sp.get('q')||'').slice(0,100),cat,stock,min:num('min',percent),rating,sort},qty=Math.max(1,Math.min(10000,Math.floor(num('qty')??10))),selected=Number(sp.get('id'));
 const ratings=new Map(),sellerIds=[...new Set(items.map(p=>p.sellerId).filter(x=>Number.isSafeInteger(x)&&x>0))];
 const wantsRatings=sp.get('ratings')==='1'||rating!==null||sort==='rating';
 // Rating requests are bounded and only triggered by the authenticated administrator.
 if(wantsRatings){const ids=sellerIds.slice(0,8);const rr=await Promise.allSettled(ids.map(id=>sellerRating(id,env,'ru-RU')));rr.forEach((v,i)=>{if(v.status==='fulfilled'&&v.value!==null)ratings.set(ids[i],v.value)})}
 const filtered=selectAdmin(items,filters,ratings),known=filtered.filter(p=>p.commissionPercent!=null),mean=known.length?known.reduce((s,p)=>s+scenario(p,1),0)/known.length:null;
 const money=n=>n===null||n===undefined?'—':new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'}).format(n);
 const opt=(arr,v)=>arr.map(([k,label])=>'<option value="'+htmlEsc(k)+'"'+(k===v?' selected':'')+'>'+htmlEsc(label)+'</option>').join('');
 const params=new URLSearchParams();for(const k of ['q','cat','stock','min','rating','sort','qty','ratings']){const v=sp.get(k);if(v!==null)params.set(k,v.slice(0,100))}
 function href(id){const p=new URLSearchParams(params);p.set('id',String(id));return '/admin?'+htmlEsc(p.toString())}
 let inspect='';
 if(items.some(p=>p.id===selected)){try{const d=await details(selected,'ru-RU',env);inspect='<section><h2>'+htmlEsc(d.name)+'</h2><p>Продавец: '+htmlEsc(d.seller.name||d.seller.id)+'</p><p>Рейтинг продавца: '+htmlEsc(d.seller.rating)+'</p><p>Положительные отзывы о товаре: '+htmlEsc(d.statistics.positivePercent===null?null:d.statistics.positivePercent+'%')+'</p><p>Продажи товара: '+htmlEsc(d.statistics.sales)+' · Возвраты: '+htmlEsc(d.statistics.refunds)+'</p><p>Базовая комиссия из карточки API: '+htmlEsc(d.commissionPercent==null?'—':d.commissionPercent+'%')+' (не индивидуальная)</p></section>'}catch(e){inspect='<section>Подробности недоступны.</section>'}}
 const table=filtered.map(p=>'<tr><td><a href="'+href(p.id)+'">'+htmlEsc(p.name)+'</a><small>ID '+p.id+' · '+htmlEsc(p.category)+' · '+htmlEsc(p.availability)+'</small></td><td>'+htmlEsc(money(p.price))+'</td><td>'+htmlEsc(ratings.get(p.sellerId))+'</td><td>'+htmlEsc(p.commissionPercent==null?'—':p.commissionPercent+'%')+'</td><td>'+htmlEsc(money(scenario(p,1)))+'</td><td>'+htmlEsc(money(scenario(p,qty)))+'</td></tr>').join('');
 const markup='<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>DIGITAL DROP Admin v0.8</title><style>:root{color-scheme:dark}*{box-sizing:border-box}body{margin:0;background:#101322;color:#f5f2ff;font:15px system-ui}main{max-width:1180px;margin:auto;padding:20px}a{color:#c4b1ff}section{background:#1b2032;border:1px solid #343952;border-radius:14px;padding:16px;margin:12px 0}h1{font-size:26px}h2{font-size:18px}small{display:block;color:#a6afc8}table{width:100%;border-collapse:collapse;min-width:800px}th,td{text-align:left;padding:10px;border-bottom:1px solid #343952;vertical-align:top}input,button,select{font:inherit;padding:9px;border-radius:8px;background:#282c43;color:white;border:1px solid #4a506c;width:100%}.scroll{overflow:auto}p{line-height:1.55}.stats,.filters{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.stats div{padding:10px;background:#252943;border-radius:10px}.stats strong{display:block;font-size:22px}.filters label{display:grid;gap:4px}.filters .full{grid-column:1/-1}.filters input[type=checkbox]{width:auto}.muted{color:#a6afc8;font-size:13px}@media(max-width:450px){main{padding:12px}.stats strong{font-size:18px}}</style><main><a href="/">← Витрина</a><h1>DIGITAL DROP / Admin v0.9</h1><p><a href="/admin/sync">Синхронизация</a> · <a href="/admin/statistics">Статистика</a> · <a href="/admin/partner-preview">Тест партнёрской системы</a></p><p><a href="/admin/commission-check">Проверить индивидуальную комиссию</a></p><p>Закрытый тестовый режим. Только чтение. Продажи и выплаты отключены.</p><section class="stats"><div>Товаров в каталоге<strong>'+items.length+'</strong></div><div>Известная базовая комиссия<strong>'+items.filter(p=>p.commissionPercent!=null).length+'</strong></div><div>После фильтра<strong>'+filtered.length+'</strong></div><div>Средняя расчётная комиссия за заказ (известные ставки)<strong>'+htmlEsc(money(mean))+'</strong></div><div>Фактические продажи проекта<strong>—</strong></div><div>Фактические начисления<strong>—</strong></div></section><p class="muted">Обновлено: '+htmlEsc(catalog.checkedAt)+'. Базовая ставка не равна индивидуальной. Сценарий предполагает одинаковую цену и ставку для каждой покупки; до налогов, расходов и возвратов. Не является доходом или прогнозом.</p><section><form class="filters" method="get" action="/admin"><label class="full">Поиск по названию или ID<input name="q" value="'+htmlEsc(filters.q)+'"></label><label>Категория<select name="cat">'+opt(categories.map(x=>[x,x==='all'?'Все':x]),cat)+'</select></label><label>Наличие<select name="stock">'+opt([['all','Любое'],['available','В наличии'],['unavailable','Нет'],['unknown','Неизвестно']],stock)+'</select></label><label>Мин. базовая комиссия, %<input name="min" type="number" min="0" max="100" step="0.1" value="'+htmlEsc(filters.min??'')+'"></label><label>Мин. рейтинг продавца (шкала API)<input name="rating" type="number" step="any" value="'+htmlEsc(rating??'')+'"></label><label>Сортировка<select name="sort">'+opt([['amount','Вознаграждение за заказ'],['rate','Процент комиссии'],['rating','Рейтинг продавца'],['price','Цена']],sort)+'</select></label><label>Условных покупок одного товара<input type="number" name="qty" min="1" max="10000" value="'+qty+'"></label><div class="full"><label style="display:block"><input type="checkbox" name="ratings" value="1" '+(wantsRatings?'checked':'')+'> Запросить рейтинги (до 8 продавцов)</label><p class="muted">Известно рейтингов: '+ratings.size+' / '+sellerIds.length+' продавцов с ID в каталоге. При фильтрации неизвестные рейтинги исключаются.</p></div><button>Применить</button><a href="/admin">Сбросить</a></form></section>'+inspect+'<section class="scroll"><table><thead><tr><th>Товар</th><th>Цена</th><th>Рейтинг API</th><th>Базовая ставка</th><th>За 1 покупку</th><th>За '+qty+' покупок (сценарий)</th></tr></thead><tbody>'+table+'</tbody></table>'+(filtered.length?'':'<p>Нет товаров по выбранным фильтрам.</p>')+'</section></main></html>';
 return secure(markup,200,{'content-type':'text/html; charset=utf-8'});
}


const AUDIT_PERMS=new Set(['view_personal_offer','token_get_perms','description_view','option_read','agent_sales_statistics_view']);
async function auditFetch(url,options={}){
 const u=new URL(url);if(u.origin!=='https://api.digiseller.com')throw Error('HOST');
 const res=await fetch(u.href,{...options,headers:{Accept:'application/json','Content-Type':'application/json'},redirect:'error',signal:AbortSignal.timeout(6000)});
 if(!res.ok)throw Error('HTTP_'+res.status);
 return res.json();
}
async function auditToken(env){
 const id=Number(env.DIGISELLER_SELLER_ID),key=env.DIGISELLER_READ_KEY;
 if(!Number.isSafeInteger(id)||id<1||typeof key!=='string'||key.length<16||key.length>512)throw Error('NOT_CONFIGURED');
 const timestamp=Math.floor(Date.now()/1000);
 const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key+timestamp)));
 const sign=Array.from(bytes,v=>v.toString(16).padStart(2,'0')).join('');
 const auth=await auditFetch('https://api.digiseller.com/api/apilogin',{method:'POST',body:JSON.stringify({seller_id:id,timestamp,sign})});
 if(Number(auth?.retval)!==0||Number(auth?.seller_id)!==id||typeof auth.token!=='string'||!auth.token)throw Error('LOGIN_FAILED');
 const perms=await auditFetch('https://api.digiseller.com/api/token/perms?token='+encodeURIComponent(auth.token));
 if(!Array.isArray(perms)||!perms.includes('view_personal_offer')||!perms.includes('token_get_perms')||perms.some(p=>!AUDIT_PERMS.has(p)))throw Error('PERMISSIONS');
 return auth.token;
}
function auditOffer(raw,productId){
 if(Number(raw?.retval)!==0||!Array.isArray(raw?.content?.items))throw Error('OFFER_RESPONSE');
 const p=raw.content.items.find(p=>Number(p.product_id)===productId);
 if(!p)return null;
 return {productId,global:percent(p.global_percent),individual:percent(p.individual_percent),participates:typeof p.in_affiliate==='boolean'?p.in_affiliate:null};
}
async function commissionAudit(request,env){
 if(typeof env.ADMIN_PASSWORD!=='string'||env.ADMIN_PASSWORD.length<32)return secure('Панель закрыта.',503,{'content-type':'text/plain; charset=utf-8'});
 if(!await adminAuthorized(request,env))return secure('Требуется авторизация.',401,{'content-type':'text/plain; charset=utf-8','www-authenticate':'Basic realm="Digital Drop admin", charset="UTF-8"'});
 if(request.method!=='GET')return secure('Method not allowed',405);
 const sp=new URL(request.url).searchParams;
 const product=Number(sp.get('product')),seller=Number(sp.get('seller'));
 const ready=typeof env.DIGISELLER_READ_KEY==='string'&&env.DIGISELLER_READ_KEY.length>=16&&Number.isSafeInteger(Number(env.DIGISELLER_SELLER_ID))&&Number(env.DIGISELLER_SELLER_ID)>0;
 let result='<p>Запрос ещё не выполнен.</p>';
 if(!ready)result='<p>Требуется настроить секреты DIGISELLER_READ_KEY и DIGISELLER_SELLER_ID. Используйте отдельный ключ только для чтения.</p>';
 else if(sp.has('product')||sp.has('seller')){
  if(!Number.isSafeInteger(product)||product<1||!Number.isSafeInteger(seller)||seller<1)result='<p>Укажите корректные числовые идентификаторы.</p>';
  else try{
   const token=await auditToken(env);
   const q=new URLSearchParams({sellerId:String(seller),productId:String(product),onlyInStock:'false',onlyIndividual:'false',page:'1',count:'10',token});
   const offer=auditOffer(await auditFetch('https://api.digiseller.com/api/agents/offer?'+q),product);
   const rate=n=>n===null?'—':htmlEsc(n)+'%';
   result=offer?'<p>Участие в партнёрской программе: '+(offer.participates===null?'неизвестно':offer.participates?'да':'нет')+'</p><p>Базовая ставка: '+rate(offer.global)+'</p><p>Индивидуальная ставка: '+rate(offer.individual)+'</p><p>Значения переданы API. Это не начисленные средства и не подтверждение права на выплаты.</p>':'<p>API не вернул предложение по выбранному товару. Это не означает нулевую комиссию.</p>';
  }catch(e){const errors={NOT_CONFIGURED:'Секреты не настроены.',LOGIN_FAILED:'Digiseller отклонил авторизацию.',PERMISSIONS:'Нужен отдельный ключ с разрешениями «Индивидуальное предложение» и «Список разрешений» без прав записи.',OFFER_RESPONSE:'Неожиданный ответ API.'};result='<p>'+htmlEsc(errors[e.message]||'Запрос не выполнен. Проверьте разрешения и доступность API.')+'</p>'}
 }
 const body='<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Проверка комиссий DIGITAL DROP</title><style>:root{color-scheme:dark}*{box-sizing:border-box}body{margin:0;background:#101322;color:#f5f2ff;font:16px system-ui}main{max-width:680px;margin:auto;padding:20px}a{color:#c4b1ff}section{background:#1b2032;border:1px solid #343952;border-radius:14px;padding:16px;margin:12px 0}label{display:block;margin:10px 0}input,button{display:block;width:100%;padding:12px;margin:6px 0;border-radius:8px;font:inherit;background:#282c43;color:white;border:1px solid #4a506c}p{line-height:1.55}</style><main><a href="/admin">← Админ-панель</a><h1>Проверка индивидуальной комиссии</h1><p>Только чтение. Покупки, ссылки для оформления заказа и выплаты отключены.</p><section><form method="get" action="/admin/commission-check"><label>ID продавца<input name="seller" type="number" min="1" step="1" required value="'+(seller>0&&Number.isSafeInteger(seller)?seller:'')+'"></label><label>ID товара<input name="product" type="number" min="1" step="1" required value="'+(product>0&&Number.isSafeInteger(product)?product:'')+'"></label><button>Проверить предложение</button></form></section><section>'+result+'</section></main></html>';
 return secure(body,200,{'content-type':'text/html; charset=utf-8'});
}


async function syncCatalog(env,ctx){
 if(!env.CATALOG_KV)throw Error('CATALOG_KV_NOT_CONFIGURED');
 const old=await env.CATALOG_KV.get(SNAPSHOT_KEY,'json');
 try{
  const fresh=await (await expanded(new Request('https://digital-drop.invalid/api/catalog'),ctx,env,true)).json();
  if(!Array.isArray(fresh.products)||!fresh.products.length)throw Error('EMPTY_SNAPSHOT');
  // Never publish a severely reduced sample after a partial upstream failure.
  if(old?.products?.length>fresh.products.length*1.25&&fresh.diagnostics?.length)throw Error('PARTIAL_REFRESH');
  await env.CATALOG_KV.put(SNAPSHOT_KEY,JSON.stringify(fresh));
  await env.CATALOG_KV.put('sync-status',JSON.stringify({ok:true,at:fresh.checkedAt,count:fresh.products.length}));
 }catch(e){await env.CATALOG_KV.put('sync-status',JSON.stringify({ok:false,at:new Date().toISOString(),error:'SYNC_FAILED'}));throw Error('SYNC_FAILED')}
}
async function statsToken(env){
 const id=Number(env.DIGISELLER_SELLER_ID),key=env.DIGISELLER_READ_KEY;
 if(!Number.isSafeInteger(id)||id<1||typeof key!=='string'||key.length<16||key.length>512)throw Error('NOT_CONFIGURED');
 const timestamp=Math.floor(Date.now()/1000);
 const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key+timestamp)));
 const sign=Array.from(bytes,v=>v.toString(16).padStart(2,'0')).join('');
 const a=await auditFetch('https://api.digiseller.com/api/apilogin',{method:'POST',body:JSON.stringify({seller_id:id,timestamp,sign})});
 if(Number(a?.retval)!==0||Number(a?.seller_id)!==id||typeof a.token!=='string'||!a.token)throw Error('LOGIN_FAILED');
 const perms=await auditFetch('https://api.digiseller.com/api/token/perms?token='+encodeURIComponent(a.token));
 if(!Array.isArray(perms)||!perms.includes('agent_sales_statistics_view')||!perms.includes('token_get_perms')||perms.some(p=>!AUDIT_PERMS.has(p)))throw Error('PERMISSIONS');
 return a.token;
}
function summarizeSales(pages){
 const sums=new Map();let sales=0,refunds=0,unknown=0;
 for(const p of pages){for(const row of p.rows){
  const status=String(row.returned),curr=typeof row.amount_currency==='string'&&/^[A-Z]{3,5}$/.test(row.amount_currency)?row.amount_currency:null,amount=numeric(row.partner_amount);
  if(status==='0')sales++;else if(status==='1')refunds++;else {unknown++;continue}
  if(!curr||amount===null){unknown++;continue}
  const acc=sums.get(curr)||{sales:0,refunds:0};
  acc[status==='0'?'sales':'refunds']+=amount;sums.set(curr,acc);
 }}
 return {sales,refunds,unknown,currencies:[...sums].map(([currency,x])=>({currency,...x}))};
}
async function readSales(env,days){
 const token=await statsToken(env);
 const fmt=t=>new Date(t+10800000).toISOString().slice(0,19).replace('T',' ');
 const now=Date.now(),date_start=fmt(now-days*86400000),date_finish=fmt(now);
 const pages=[];let total=0,maxPage=1;
 for(let page=1;page<=Math.min(maxPage,3);page++){
  const raw=await auditFetch('https://api.digiseller.com/api/agent-sales/v2?token='+encodeURIComponent(token),{method:'POST',body:JSON.stringify({date_start,date_finish,returned:0,page,rows:100})});
  if(Number(raw?.retval)!==0||!Array.isArray(raw.rows)||!Number.isSafeInteger(Number(raw.total_rows))||Number(raw.total_rows)<0||Number(raw.page)!==page)throw Error('STATS_RESPONSE');
  total=Number(raw.total_rows);maxPage=Math.max(1,Math.ceil(total/100));
  // Discard all buyer identifiers and other private row fields immediately.
  pages.push({rows:raw.rows.map(x=>({returned:x.returned,amount_currency:x.amount_currency,partner_amount:x.partner_amount}))});
 }
 return {...summarizeSales(pages),total,partial:pages.reduce((n,p)=>n+p.rows.length,0)!==total,date_start,date_finish};
}
function adminGate(request,env){return (async()=>{if(typeof env.ADMIN_PASSWORD!=='string'||env.ADMIN_PASSWORD.length<32)return secure('Панель закрыта.',503,{'content-type':'text/plain; charset=utf-8'});if(!await adminAuthorized(request,env))return secure('Требуется авторизация.',401,{'content-type':'text/plain; charset=utf-8','www-authenticate':'Basic realm="Digital Drop admin", charset="UTF-8"'});if(request.method!=='GET')return secure('Method not allowed',405);return null})()}
function subpage(title,content){return secure('<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+htmlEsc(title)+'</title><style>:root{color-scheme:dark}body{margin:0;background:#101322;color:#f5f2ff;font:16px system-ui}main{max-width:760px;margin:auto;padding:20px}a{color:#c4b1ff}section{background:#1b2032;border:1px solid #343952;border-radius:14px;padding:16px;margin:12px 0}p{line-height:1.55}input,button,select{font:inherit;padding:10px;background:#282c43;color:white;border:1px solid #4a506c;border-radius:8px}code{overflow-wrap:anywhere}</style><main><a href="/admin">← Админ-панель</a><h1>'+htmlEsc(title)+'</h1>'+content+'</main></html>',200,{'content-type':'text/html; charset=utf-8'})}
async function adminStats(request,env){
 const denied=await adminGate(request,env);if(denied)return denied;
 const sp=new URL(request.url).searchParams,days=sp.get('days')==='30'?30:7;let content='<p>Статистика всей агентской учётной записи, не только DIGITAL DROP. Суммы разделены по валютам; не являются балансом WebMoney. Данные покупателей не отображаются и не сохраняются.</p><form method="get" action="/admin/statistics"><label>Период <select name="days"><option value="7">7 дней</option><option value="30" '+(days===30?'selected':'')+'>30 дней</option></select></label> <button name="run" value="1">Получить статистику</button></form>';
 if(sp.get('run')==='1'){try{const d=await readSales(env,days);content+='<section><p>'+htmlEsc(d.date_start)+' — '+htmlEsc(d.date_finish)+' (МСК)</p><p>Записей API: '+d.total+' · обработано продаж: '+d.sales+' · возвратов: '+d.refunds+'</p>'+(d.partial?'<p>Неполная выборка: максимум 300 записей. Суммы только по обработанным строкам.</p>':'')+(d.unknown?'<p>Строки с неполными данными: '+d.unknown+'</p>':'')+d.currencies.map(c=>'<p>'+htmlEsc(c.currency)+': вознаграждение по продажам '+htmlEsc(c.sales.toFixed(2))+'; по возвратам '+htmlEsc(c.refunds.toFixed(2))+'</p>').join('')+'</section>'}catch(e){content+='<section>Статистика недоступна. '+htmlEsc(e.message==='PERMISSIONS'?'Требуется разрешение «Статистика — продажи в качестве агента» без прав записи.':e.message==='NOT_CONFIGURED'?'Настройте существующие секреты для чтения.':'API не подтвердил запрос. Суммы не рассчитаны.')+'</section>'}}
 return subpage('Агентская статистика v0.9',content);
}
async function adminSync(request,env){
 const denied=await adminGate(request,env);if(denied)return denied;
 let status=null,snapshot=null;try{if(env.CATALOG_KV){status=await env.CATALOG_KV.get('sync-status','json');snapshot=await env.CATALOG_KV.get(SNAPSHOT_KEY,'json')}}catch(e){}
 return subpage('Синхронизация каталога','<section><p>KV: '+(env.CATALOG_KV?'подключено':'не подключено')+'</p><p>Последняя попытка: '+htmlEsc(status?.at)+'</p><p>Результат: '+(status?status.ok?'успешно':'ошибка; сохранена последняя успешная выборка':'пока нет данных')+'</p><p>Сохранено товаров: '+htmlEsc(snapshot?.products?.length)+'</p><p>Последняя успешная загрузка: '+htmlEsc(snapshot?.checkedAt)+'</p><p>Цель: до 500 товаров. Расписание: каждые 30 минут. При отсутствии снимка используется прежний онлайн-каталог.</p></section>');
}
async function partnerPreview(request,env){
 const denied=await adminGate(request,env);if(denied)return denied;
 const id=Number(new URL(request.url).searchParams.get('id'));
 const valid=Number.isSafeInteger(id)&&id>0&&id<10000000000;
 return subpage('Тест партнёрской системы','<p>Имитация маршрута покупки: без перехода к продавцу, оплаты и начисления комиссии.</p><form method="get" action="/admin/partner-preview"><label>ID товара <input type="number" name="id" min="1" max="9999999999" required value="'+(valid?id:'')+'"></label> <button>Сформировать тест</button></form>'+(valid?'<section><p>Тестовая ссылка (локальная, без заказа):</p><code>/admin/partner-preview?id='+id+'</code><p>Маршрут проверен. Реальный переход и партнёрская атрибуция отключены.</p></section>':''));
}

export default {async scheduled(controller,env,ctx){await syncCatalog(env,ctx)},async fetch(request,env,ctx){
 const url=new URL(request.url);
 if(url.pathname==='/admin/statistics')return adminStats(request,env);
 if(url.pathname==='/admin/sync')return adminSync(request,env);
 if(url.pathname==='/admin/partner-preview')return partnerPreview(request,env);
 if(url.pathname==='/admin/commission-check')return commissionAudit(request,env);
 if(url.pathname==='/admin'||url.pathname==='/admin/')return adminPage(request,env,ctx);
 if(url.pathname.startsWith('/api/product/')){
  if(request.method!=='GET')return json({error:'Method not allowed'},405);
  const match=url.pathname.match(/^\/api\/product\/([1-9][0-9]{0,9})$/);if(!match)return json({error:'Invalid product ID'},400);
  try{const id=Number(match[1]);return json({version:'0.7',product:await details(id,url.searchParams.get('lang')==='en-US'?'en-US':'ru-RU',env)})}catch(e){return json({error:'DETAIL_UNAVAILABLE'},502)}
 }
 if(url.pathname==='/api/catalog'){if(request.method!=='GET')return json({error:'Method not allowed'},405);try{return await expanded(request,ctx,env)}catch(e){return json({version:'0.6',error:'CATALOG_UNAVAILABLE',diagnostics:[String(e.message).slice(0,400)],revision:'0.9'},502)}}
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
