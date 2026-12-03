import {readFileSync} from 'node:fs';
import {performance} from 'node:perf_hooks';
import assert from 'node:assert/strict';
const mode=process.argv[2];
assert(['burst','soak','isolated'].includes(mode),'Choose explicit mode');
const production=mode!=='isolated';
const site='https://itronicrioverde-pixel.github.io/Yes-Park/';
const origin=production?'https://ajerazedcephwtpwxnvl.supabase.co':process.env.API_URL;
assert(production||['http://127.0.0.1:54321','http://localhost:54321'].includes(origin),'Isolation required');
const key=production?readFileSync('js/config.js','utf8').match(/supabaseAnonKey:\s*['"]([^'"]+)['"]/)?.[1]:process.env.ANON_KEY;
assert(key&&(key.startsWith('sb_publishable_')||JSON.parse(Buffer.from(key.split('.')[1],'base64url')).role==='anon'),'Public key only');
const headers={apikey:key,...(key.startsWith('sb_publishable_')?{}:{Authorization:'Bearer '+key}),'Content-Type':'application/json'};
const base=origin+'/rest/v1';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const route=(kind,query='',sort='recent',limit=17)=>({label:'catalog_'+kind,path:'/rpc/yespark_search_catalog',body:{p_kind:kind,p_query:query,p_category:null,p_sort:sort,p_limit:limit,p_offset:0},array:true});
const home=[
 route('empresa','','recent',9),
 {label:'home_services',path:'/yespark_catalog_public?select=*&kind=eq.servico&order=rating_avg.desc,created_at.desc&limit=9',array:true},
 {label:'ads',path:'/ads?select=*&order=created_at.desc&limit=51',array:true},
 {label:'banners',path:'/banners?select=*&order=sort_order.asc&limit=80',array:true}
];
const browsing=[route('empresa'),route('servico','','rating'),route('servico','limpeza','rating'),route('empresa','mercado'),{label:'categories',path:'/listing_categories?select=kind,name&order=name.asc',array:true},home[2],home[3]];
const pct=(xs,p)=>xs[Math.max(0,Math.ceil(xs.length*p)-1)]||0;
const quantiles=xs=>{const sorted=xs.slice().sort((a,b)=>a-b);return {p50_ms:Math.round(pct(sorted,.5)),p95_ms:Math.round(pct(sorted,.95)),p99_ms:Math.round(pct(sorted,.99)),max_ms:Math.round(sorted.at(-1)||0)}};
let allRequests=0,allBytes=0;
const requestBudget=production?30000:100000,byteBudget=production?100*1024*1024:1024*1024*1024;
async function stage(n,seconds=0){
 const started=performance.now(),deadline=started+seconds*1000;
 const cap=production?200:500,records=[],flows=[],byRoute={};
 let inFlight=0,maxInFlight=0,maxActive=0,active=0,errors=0,aborted=0,stop='',issued=0;
 const waiters=[];
 const acquire=async()=>{if(stop)return false;if(inFlight<cap){inFlight++;maxInFlight=Math.max(maxInFlight,inFlight);return true}return new Promise(resolve=>waiters.push(resolve))};
 const release=()=>{inFlight--;while(waiters.length){const w=waiters.shift();if(stop){w(false);continue}inFlight++;maxInFlight=Math.max(maxInFlight,inFlight);w(true);break}};
 const fail=reason=>{if(!stop){stop=reason;console.log('GUARD '+JSON.stringify({n,reason,issued,errors}))}while(waiters.length)waiters.shift()(false)};
 async function req(r){
  const begin=performance.now();
  if(!await acquire()){aborted++;return false}
  if(allRequests>=requestBudget||allBytes>=byteBudget){release();fail('request/egress budget');aborted++;return false}
  issued++;allRequests++;let status=0,correct=false,size=0;
  try{
   const response=await fetch(r.url||base+r.path,{method:r.body?'POST':'GET',headers:r.url?{}:headers,body:r.body?JSON.stringify(r.body):undefined,signal:AbortSignal.timeout(12000)});
   status=response.status;
   const data=await response.text();size=Buffer.byteLength(data);allBytes+=size;
   correct=response.ok&&(r.array?Array.isArray(JSON.parse(data)):data.includes('id="view-home"'));
  }catch{}
  const ms=performance.now()-begin;
  records.push(ms);const x=byRoute[r.label]??={requests:0,errors:0,ms:[],statuses:{}};x.requests++;x.ms.push(ms);x.statuses[status]=(x.statuses[status]||0)+1;
  if(!correct){errors++;x.errors++}
  if(status===0||status===429||status>=500)fail('HTTP '+status);
  else if(records.length>=50&&errors/records.length>.01)fail('error rate > 1%');
  if(records.length%100===0&&pct(records.slice(-100).sort((a,b)=>a-b),.95)>3000)fail('recent p95 > 3000ms');
  if(allBytes>=byteBudget)fail('response byte budget');
  release();return correct;
 }
 async function entry(i){
  if(stop)return;
  active++;maxActive=Math.max(active,maxActive);const begin=performance.now();
  // Start every visitor together in burst mode; cap outstanding HTTP operations.
  try{
   if(production&&!await req({label:'page_html',url:site}))return;
   const results=await Promise.all(home.map(req));
   if(results.every(Boolean))flows.push(performance.now()-begin);
  }finally{active--}
 }
 if(!seconds)await Promise.all(Array.from({length:n},(_,i)=>entry(i)));
 else await Promise.all(Array.from({length:n},(_,i)=>(async()=>{
  await sleep(i*40);
  if(stop)return;
  await entry(i);
  for(let j=0;!stop&&performance.now()<deadline;j++){
   const delay=15000+((i*131+j*607)%10001);
   await sleep(Math.min(delay,Math.max(0,deadline-performance.now())));
   if(stop||performance.now()>=deadline)break;
   active++;maxActive=Math.max(maxActive,active);
   try{await req(browsing[(i+j)%browsing.length])}finally{active--}
  }
 })()));
 const result={mode,visitors:n,planned_seconds:seconds,elapsed_s:+((performance.now()-started)/1000).toFixed(2),entry_completed:flows.length,entry_latency:quantiles(flows),issued,completed:records.length,errors,aborted,max_in_flight:maxInFlight,max_active_flows:maxActive,...quantiles(records),stopped:stop||null,total_requests:allRequests,total_response_bytes:allBytes,endpoints:Object.fromEntries(Object.entries(byRoute).map(([k,v])=>[k,{requests:v.requests,errors:v.errors,statuses:v.statuses,...quantiles(v.ms)}]))};
 console.log('CAPACITY_RESULT '+JSON.stringify(result));
 assert(!stop&&errors===0&&aborted===0&&flows.length===n&&issued>0,'Stage failed safety/correctness criteria');
 assert(result.entry_latency.p95_ms<=8000,'Entry p95 over 8 seconds');
 assert(result.p95_ms<=3000,'Request p95 over 3 seconds');
 if(seconds)assert(result.elapsed_s>=seconds-.5,'Incomplete sustained test');
}
if(mode==='burst'){for(const n of [10,50,100,200]){await stage(n);if(n!==200)await sleep(2000)}}
if(mode==='soak'){for(const [n,s] of [[50,300],[100,600],[200,1800]])await stage(n,s)}
if(mode==='isolated'){
 const {createClient}=await import('@supabase/supabase-js');
 const service=createClient(origin,process.env.SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
 const {randomUUID}=await import('node:crypto');
 const seed=Array.from({length:1000},(_,i)=>({id:randomUUID(),kind:i%2?'empresa':'servico',name:'QA catalogo '+i,category:i%2?'Mercado':'Limpeza',description:'Registro sintetico de capacidade',active:true,sample:true}));
 for(let i=0;i<seed.length;i+=100){const r=await service.from('listings').insert(seed.slice(i,i+100));assert(!r.error,'Local seed listings')}
 const reviews=seed.flatMap(x=>Array.from({length:4},(_,j)=>({listing_id:x.id,display_name:'QA visitante',comment:'Comentario sintetico de capacidade',stars:3+j%3,status:'approved'})));
 for(let i=0;i<reviews.length;i+=100){const r=await service.from('reviews').insert(reviews.slice(i,i+100));assert(!r.error,'Local seed reviews')}
 console.log('PASS isolated fixture: 1000 listings, 4000 reviews');
 for(const [n,s] of [[300,600],[500,300]]){await stage(n);await stage(n,s)}
}
console.log('CAPACITY_COMPLETE '+JSON.stringify({mode,allRequests,allBytes}));