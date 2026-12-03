/* Métricas opcionais do piloto: sem texto livre, IP, nomes ou rastreadores externos. */
(function(g){'use strict';
const CHOICE='yp_metrics_choice_v1',VISITOR='yp_metrics_browser_v1',DAY=86400000;
const labels={home:'Início',businesses:'Empresas',services:'Serviços',promos:'Propagandas',whatsapp:'WhatsApp',instagram:'Instagram',search_empresa:'Buscas de empresas',search_servico:'Buscas de serviços',cat_tecnologia:'Tecnologia',cat_beleza:'Beleza',cat_alimentacao:'Alimentação',cat_moda:'Moda',cat_casa:'Casa e decoração',cat_educacao:'Educação',cat_eletrica:'Elétrica',cat_limpeza:'Limpeza',cat_ar_condicionado:'Ar-condicionado',cat_hidraulica:'Hidráulica',cat_reformas:'Reformas',cat_jardinagem:'Jardinagem',cat_outros:'Outros'};
const cats={'tecnologia':'cat_tecnologia','beleza':'cat_beleza','alimentacao':'cat_alimentacao','moda':'cat_moda','casa & decoracao':'cat_casa','educacao':'cat_educacao','eletrica':'cat_eletrica','limpeza':'cat_limpeza','ar-condicionado':'cat_ar_condicionado','hidraulica':'cat_hidraulica','reformas':'cat_reformas','jardinagem':'cat_jardinagem','outros':'cat_outros'};
const devices={iphone:'iPhone / iPad',android:'Android',desktop:'Computador',outro:'Outro'};
const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
const categoryEvent=s=>cats[norm(s)]||null;
const source=s=>new URLSearchParams(s).get('origem')==='grupo'?'grupo':'direto';
const device=(ua,touch=0)=>/iPhone|iPad|iPod/i.test(ua)||/Macintosh/i.test(ua)&&touch>1?'iphone':/Android/i.test(ua)?'android':/Windows|Macintosh|Linux|CrOS/i.test(ua)?'desktop':'outro';
const uuid=s=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s);
const duration=n=>Math.floor(Math.max(0,Number(n)||0)/60)+'m '+Math.floor(Math.max(0,Number(n)||0)%60)+'s';
const elapsed=(last,now,activity,visible)=>visible?Math.max(0,Math.min(now,activity+90000)-last):0;
function mount(ctx){
 const consent=document.getElementById('yp-metrics-choice'),pref=document.getElementById('yp-metrics-preference'),panel=document.getElementById('yp-metrics-panel');
 if(!consent||!panel||!ctx.live)return null;
 let storage;try{storage=g.localStorage;storage.getItem(CHOICE)}catch{return null}
 let visit=null,busy=false,last=Date.now(),activity=last,visible=!document.hidden,enabled=false,blocked=false,refreshBusy=false,refreshToken=0;
 let choice=storage.getItem(CHOICE);
 const save=(k,v)=>{try{storage.setItem(k,v);return true}catch{return false}};
 const allowed=()=>enabled&&!blocked&&!ctx.admin();
 const newId=()=>g.crypto.randomUUID();
 function sample(){
  const now=Date.now();
  if(visit&&allowed())visit.ms=Math.min(75000,visit.ms+elapsed(last,now,activity,visible));
  last=now;
 }
 function begin(){
  if(!allowed()||document.hidden||visit)return;
  if(!g.crypto?.randomUUID)return;
  let b;try{b=JSON.parse(storage.getItem(VISITOR)||'null')}catch{}
  const now=Date.now();if(!b||!uuid(b.id)||!Number.isFinite(b.until)||b.until<=now){b={id:newId(),until:now+30*DAY};if(!save(VISITOR,JSON.stringify(b)))return}
  visit={id:newId(),visitor:b.id,start:now,seq:0,ms:0,events:{home:1},listings:{},pending:null};
  last=activity=now;visible=true;void flush();
 }
 function bump(k){if(!allowed())return;if(!visit)begin();if(visit&&Object.hasOwn(labels,k))visit.events[k]=Math.min(20,(visit.events[k]||0)+1)}
 function listing(id){if(!allowed()||!uuid(id))return;if(!visit)begin();if(visit&&(Object.hasOwn(visit.listings,id)||Object.keys(visit.listings).length<20))visit.listings[id]=Math.min(20,(visit.listings[id]||0)+1)}
 async function flush(close=false){
  const v=visit;if(!allowed()||!v||busy)return;
  sample();
  if(!v.pending){
   v.pending={p_id:v.id,p_visitor:v.visitor,p_source:source(location.search),p_device:device(navigator.userAgent,navigator.maxTouchPoints),p_seq:++v.seq,p_seconds:Math.min(75,Math.floor(v.ms/1000)),p_events:v.events,p_listing_views:v.listings,p_closed:close};
   v.events={};v.listings={};v.ms=0;
  }
  const body=v.pending;busy=true;
  try{
   const key=ctx.key,headers={apikey:key,'Content-Type':'application/json',...(key.startsWith('eyJ')?{Authorization:'Bearer '+key}:{})};
   const res=await fetch(ctx.base.replace(/\/$/,'')+'/rest/v1/rpc/yespark_visit_record',{method:'POST',headers,body:JSON.stringify(body),keepalive:close,signal:AbortSignal.timeout(8000)});
   if(!res.ok)throw Error('analytics unavailable');
   const ok=await res.json();if(visit!==v)return;
   if(ok===true){v.pending=null;if(body.p_closed)visit=null}
   else{visit=null;blocked=true}
  }catch{/* Optional analytics must never interrupt the catalogue. Retry same sequence on next tick. */}
  finally{busy=false}
 }
 function setChoice(yes){
  const val=yes?'yes':'no';if(!save(CHOICE,val))return;choice=val;
  if(!yes){enabled=false;visit=null;try{storage.removeItem(VISITOR)}catch{}}
  else{enabled=true;blocked=false;begin()}
  consent.hidden=true;if(pref)pref.textContent=yes?'Privacidade de uso (ativada)':'Privacidade de uso (desativada)';
 }
 consent.querySelector('[data-metrics-yes]').addEventListener('click',()=>setChoice(true));
 consent.querySelector('[data-metrics-no]').addEventListener('click',()=>setChoice(false));
 pref?.addEventListener('click',()=>{consent.hidden=!consent.hidden});
 function start(){
  if(ctx.admin()){consent.hidden=true;return}
  choice=storage.getItem(CHOICE);enabled=choice==='yes';consent.hidden=choice==='yes'||choice==='no';
  if(pref)pref.textContent=enabled?'Privacidade de uso (ativada)':'Privacidade de uso';
  if(enabled)begin();
 }
 function touch(){sample();activity=Date.now();if(allowed()&&!visit)begin()}
 for(const type of ['pointerdown','keydown','scroll','touchstart'])document.addEventListener(type,touch,{passive:true,capture:true});
 document.addEventListener('visibilitychange',()=>{sample();visible=!document.hidden;last=Date.now();if(visible&&allowed()){activity=last;if(!visit)begin()}});
 g.addEventListener('pagehide',()=>{void flush(true)});
 const ticker=setInterval(()=>{
  if(!allowed()){visit=null;return}
  sample();if(document.hidden)return;
  if(visit&&Date.now()-visit.start>=4*3600000){void flush(true);return}
  if(visit&&(Date.now()-activity<=90000||visit.ms>=1000||visit.pending||Object.keys(visit.events).length||Object.keys(visit.listings).length))void flush();
 },60000);
 const content=panel.querySelector('[data-metrics-content]'),period=panel.querySelector('[data-metrics-period]'),status=panel.querySelector('[data-metrics-status]');
 const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e};
 function list(title,items,format){
  const section=el('section',undefined,'yp-metrics-section');section.appendChild(el('h4',title));
  const max=Math.max(1,...items.map(i=>Number(i.n)||0));
  if(!items.length)section.appendChild(el('p','Sem dados no período.','hint'));
  for(const item of items){const row=el('div',undefined,'yp-metrics-bar-row'),line=el('div',undefined,'yp-metrics-bar-label');line.append(el('span',format(item)),el('strong',String(item.n)));const bar=el('div',undefined,'yp-metrics-track'),fill=el('div',undefined,'yp-metrics-fill');fill.style.width=Math.max(0,Math.min(100,Number(item.n)/max*100))+'%';bar.appendChild(fill);row.append(line,bar);section.appendChild(row)}
  return section;
 }
 const date=s=>new Date(s).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
 function render(r){
  content.replaceChildren();const t=r.totals||{},grid=el('div',undefined,'yp-metrics-grid');
  for(const [k,v] of [['Visitantes estimados',t.visitors],['Ativos (últimos 90s)',r.active_now],['Visitas',t.visits],['Tempo médio ativo',duration(t.avg_seconds)],['Pelo link do grupo',t.group_visitors],['Visitantes que voltaram',r.returning]]){
   const card=el('div',undefined,'yp-metrics-kpi');card.append(el('span',k),el('strong',String(v??0)));grid.appendChild(card)
  }
  content.appendChild(grid);
  const plots=el('div',undefined,'yp-metrics-plots');
  const daily=Number(period.value)!==1;
  plots.append(list(daily?'Acessos por dia':'Acessos por hora',daily?r.daily||[]:r.hourly||[],x=>daily?String(x.day).split('-').slice(1).reverse().join('/'):x.hour+'h'),list('Dispositivos',r.devices||[],x=>devices[x.device]||'Outro'),list('Uso das funções',(r.events||[]).filter(x=>!x.key.startsWith('cat_')),x=>labels[x.key]||x.key),list('Categorias procuradas',(r.events||[]).filter(x=>x.key.startsWith('cat_')),x=>labels[x.key]||x.key),list('Cadastros mais visualizados',r.listings||[],x=>x.name));
  content.appendChild(plots);
  const recent=el('section',undefined,'yp-metrics-section');recent.appendChild(el('h4','Últimas 50 visitas'));
  const table=el('div',undefined,'yp-metrics-recent');
  for(const v of r.recent||[]){const row=el('div',undefined,'yp-metrics-visit');row.append(el('strong','#'+v.code),el('span',date(v.started_at)),el('span',v.source==='grupo'?'Grupo':'Direto'),el('span',devices[v.device]||'Outro'),el('span',duration(v.active_seconds)),el('span',v.active?'Ativo recentemente':'Inativo / saiu'));table.appendChild(row)}
  if(!table.children.length)table.appendChild(el('p','Nenhum acesso medido ainda.','hint'));recent.appendChild(table);content.appendChild(recent);
 }
 async function refresh(){
  if(refreshBusy||!ctx.admin()||panel.hidden)return;
  refreshBusy=true;const token=++refreshToken;status.textContent='Atualizando...';
  try{const {data,error}=await ctx.client().rpc('yespark_visit_report',{p_days:Number(period.value)});if(error)throw error;if(token!==refreshToken||!ctx.admin()||panel.hidden)return;render(data);status.textContent='Atualizado às '+new Date().toLocaleTimeString('pt-BR',{timeZone:'America/Sao_Paulo'})}
  catch{status.textContent='Não foi possível consultar as métricas. Tente atualizar.'}
  finally{refreshBusy=false}
 }
 const open=document.getElementById('yp-metrics-open');open?.addEventListener('click',()=>{if(!ctx.admin())return;panel.hidden=!panel.hidden;open.setAttribute('aria-expanded',String(!panel.hidden));if(!panel.hidden)void refresh();else{refreshToken++;content.replaceChildren()}});
 panel.querySelector('[data-metrics-refresh]').addEventListener('click',refresh);
 period.addEventListener('change',()=>{if(refreshBusy){setTimeout(refresh,1000)}else void refresh()});
 const link=panel.querySelector('[data-metrics-link]');link.value=new URL('./?origem=grupo',location.href).href;
 panel.querySelector('[data-metrics-copy]').addEventListener('click',async()=>{try{await navigator.clipboard.writeText(link.value);status.textContent='Link copiado.'}catch{link.select();status.textContent='Selecione e copie o link.'}});
 setInterval(()=>{if(ctx.admin()&&!panel.hidden&&!document.hidden&&document.getElementById('view-admin')?.classList.contains('active'))void refresh()},30000);
 return {start,event:bump,listing,stop(){visit=null;enabled=false;consent.hidden=true;panel.hidden=true;content.replaceChildren()},dispose(){clearInterval(ticker)}};
}
g.YesparkMetrics={mount,source,device,categoryEvent,elapsed,duration};
})(typeof window!=='undefined'?window:globalThis);
