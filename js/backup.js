/* Yes! Park: exportacao ZIP e restauracao aditiva. Sem credenciais privilegiadas. */
(function(global){
'use strict';
const TABLES=['listing_categories','listings','ads','banners','reviews','site_settings','legal_contact'];
const MAX=200*1024*1024, MAX_FILE=2*1024*1024, MAX_ROWS=20000, MAX_FILES=20000;
const enc=new TextEncoder(), dec=new TextDecoder('utf-8',{fatal:true});
const TYPES=['image/png','image/jpeg','image/webp'];
const fail=m=>{throw Error(m)};
const safeName=n=>typeof n==='string'&&n.length<=512&&/^[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*$/.test(n)&&n.split('/').every(p=>p!=='.'&&p!=='..');
const baseUrl=s=>new URL(s).origin;
const bytes=x=>x instanceof Uint8Array?x:new Uint8Array(x);
async function hash(x){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes(x))),v=>v.toString(16).padStart(2,'0')).join('')}
function imageType(b){return b[0]===137&&b[1]===80&&b[2]===78&&b[3]===71?'image/png':b[0]===255&&b[1]===216&&b[2]===255?'image/jpeg':b[0]===82&&b[1]===73&&b[2]===70&&b[3]===70&&b[8]===87&&b[9]===69&&b[10]===66&&b[11]===80?'image/webp':''}
function checkTables(t){
 if(!t||typeof t!=='object'||Array.isArray(t)||Object.keys(t).length!==TABLES.length)fail('Estrutura de dados invalida.');
 for(const k of TABLES){if(!Array.isArray(t[k])||t[k].length>MAX_ROWS||t[k].some(r=>!r||typeof r!=='object'||Array.isArray(r)))fail('Tabela invalida: '+k)}
 if(enc.encode(JSON.stringify(t)).length>9*1024*1024)fail('Dados acima do limite de restauracao.');
}
function checkMedia(m){if(!Array.isArray(m)||m.length>MAX_FILES)fail('Inventario de imagens invalido.');const seen=new Set();let total=0;for(const x of m){if(!x||!safeName(x.name)||seen.has(x.name)||!Number.isSafeInteger(x.size)||x.size<1||x.size>MAX_FILE||!TYPES.includes(x.type))fail('Arquivo de midia invalido.');seen.add(x.name);total+=x.size}if(total>MAX-12*1024*1024)fail('Backup acima do limite desta versao (200 MB). Use exportacao por CLI.');return total}
function checkReferences(t,m,base){
 const prefix=baseUrl(base)+'/storage/v1/object/public/yespark-media/',names=new Set(m.map(x=>x.name));
 for(const k of ['listings','ads','banners'])for(const r of t[k])for(const field of k==='listings'?['image_url','profile_image_url']:['image_url']){
 const u=r[field];if(typeof u!=='string'||!u.startsWith(prefix))continue;
 let name;try{name=decodeURIComponent(u.slice(prefix.length))}catch{fail('Referencia de imagem invalida.')}
 if(!names.has(name))fail('Imagem referenciada ausente no Storage: '+name);
 }
}
// Restauracao seletiva: identifica o que esta no backup e nao existe hoje, para o admin escolher o que volta.
const LABELS={listing_categories:'Categorias',listings:'Empresas e prestadores',ads:'Propagandas',banners:'Banners',reviews:'Avaliações',site_settings:'Configurações',legal_contact:'Contato do responsável'};
const OFF_BY_DEFAULT=new Set(['reviews']);
const MAX_LIST=300;
const rowKey=(t,r)=>t==='listing_categories'?String(r?.kind)+'|'+String(r?.name).toLowerCase():t==='site_settings'?String(r?.key):String(r?.id);
function rowText(t,r){
 if(t==='listing_categories')return (r.kind==='servico'?'Serviço':'Empresa')+': '+r.name;
 if(t==='listings')return String(r.name||r.id);
 if(t==='ads'||t==='banners')return String(r.title||r.id);
 if(t==='reviews')return String(r.display_name||'Sem nome')+' ('+r.stars+(r.stars==1?' estrela':' estrelas')+', '+({approved:'aprovada',hidden:'oculta',pending:'pendente'}[r.status]||'sem status')+'): '+String(r.comment||'').slice(0,90);
 if(t==='site_settings')return String(r.key);
 return 'Contato do responsável pelo guia';
}
function missingRows(archive,live){
 const out={};
 for(const t of TABLES){const have=new Set(live[t].map(r=>rowKey(t,r)));out[t]=archive[t].filter(r=>!have.has(rowKey(t,r)))}
 return out;
}
// Mantem so o que foi marcado e tira o que dependeria de uma empresa que nao vai existir (evita erro de chave estrangeira).
function selectRows(missing,live,chosen){
 const tables={},dropped={ads:0,reviews:0,banners:0};
 for(const t of TABLES)tables[t]=missing[t].filter(r=>chosen.has(t+':'+rowKey(t,r)));
 const listings=new Set([...live.listings,...tables.listings].map(r=>String(r.id)));
 for(const t of ['ads','reviews']){const keep=tables[t].filter(r=>listings.has(String(r.listing_id)));dropped[t]=tables[t].length-keep.length;tables[t]=keep}
 const banners=tables.banners.filter(r=>!r.target_id||listings.has(String(r.target_id)));dropped.banners=tables.banners.length-banners.length;tables.banners=banners;
 return {tables,dropped};
}
function referencedMedia(tables,base){
 const prefix=baseUrl(base)+'/storage/v1/object/public/yespark-media/',names=new Set();
 for(const k of ['listings','ads','banners'])for(const r of tables[k]||[])for(const field of k==='listings'?['image_url','profile_image_url']:['image_url']){
 const u=r[field];if(typeof u!=='string'||!u.startsWith(prefix))continue;
 try{names.add(decodeURIComponent(u.slice(prefix.length)))}catch{}
 }
 return names;
}
let zipPromise;
async function loadZip(){
 if(global.JSZip?.version==='3.10.1')return global.JSZip;
 if(!zipPromise)zipPromise=new Promise((resolve,reject)=>{const s=document.createElement('script');s.src='./js/vendor/jszip-3.10.1.min.js';s.onload=()=>global.JSZip?.version==='3.10.1'?resolve(global.JSZip):reject(Error('Biblioteca ZIP invalida.'));s.onerror=()=>reject(Error('Nao foi possivel carregar biblioteca ZIP.'));document.head.appendChild(s)}).catch(e=>{zipPromise=null;throw e});
 return zipPromise;
}
async function buildArchive(snap,base,download,progress=()=>{}){
 checkTables(snap.tables);checkMedia(snap.media);checkReferences(snap.tables,snap.media,base);
 const Zip=await loadZip(),zip=new Zip(),tables=enc.encode(JSON.stringify(snap.tables)),media=[];
 zip.file('tables.json',tables,{createFolders:false});
 let done=0;
 // Four concurrent downloads, avoiding a request burst as the catalog grows.
 for(let i=0;i<snap.media.length;i+=4){
 const group=await Promise.all(snap.media.slice(i,i+4).map(async x=>{
 const b=bytes(await download(x.name));if(b.length!==x.size||imageType(b)!==x.type)fail('Imagem alterada ou invalida: '+x.name);
 return {entry:{name:x.name,size:b.length,type:x.type,sha256:await hash(b)},b};
 }));
 for(const {entry,b} of group){zip.file('media/'+entry.name,b,{createFolders:false});media.push(entry);progress(++done,snap.media.length)}
 }
 const manifest={format:'yespark-backup',version:1,source:baseUrl(base),createdAt:new Date().toISOString(),tablesHash:await hash(tables),media};
 zip.file('manifest.json',JSON.stringify(manifest),{createFolders:false});
 const archive=await zip.generateAsync({type:'uint8array',compression:'STORE',streamFiles:false});
 if(archive.length>MAX)fail('ZIP excede o limite de 200 MB.');
 return archive;
}
// Accept only the bounded STORE-format ZIPs generated here, not arbitrary compressed archives.
function preflight(b){
 if(b.length<22||b.length>MAX)fail('Tamanho do ZIP invalido.');
 const v=new DataView(b.buffer,b.byteOffset,b.byteLength),u16=p=>v.getUint16(p,true),u32=p=>v.getUint32(p,true),e=b.length-22;
 if(u32(e)!==0x06054b50||u16(e+4)||u16(e+6)||u16(e+20)||u16(e+8)!==u16(e+10))fail('Formato ZIP nao suportado.');
 const count=u16(e+10),start=u32(e+16);if(count<2||count>MAX_FILES+2||start+u32(e+12)!==e||start>e)fail('Diretorio ZIP invalido.');
 const seen=new Set(),ranges=[];let c=start,total=0;
 for(let i=0;i<count;i++){
 if(c+46>e||u32(c)!==0x02014b50)fail('Entrada ZIP invalida.');
 const flags=u16(c+8),method=u16(c+10),size=u32(c+24),len=u16(c+28),off=u32(c+42);
 if(flags&~0x800||method!==0||u32(c+20)!==size||u16(c+30)||u16(c+32)||u16(c+34)||!len||c+46+len>e||off+30>start)fail('ZIP comprimido ou estrutura nao suportada.');
 const name=dec.decode(b.subarray(c+46,c+46+len));
 if(seen.has(name)||!(name==='manifest.json'||name==='tables.json'||name.startsWith('media/')&&safeName(name.slice(6))))fail('Nome de arquivo ZIP invalido.');
 seen.add(name);
 if(size>(name.startsWith('media/')?MAX_FILE:10*1024*1024))fail('Entrada ZIP acima do limite.');
 if(u32(off)!==0x04034b50||u16(off+6)!==flags||u16(off+8)!==0||u32(off+14)!==u32(c+16)||u32(off+18)!==size||u32(off+22)!==size||u16(off+26)!==len||u16(off+28))fail('Cabecalho local ZIP invalido.');
 const data=off+30+len,end=data+size;
 if(end>start||dec.decode(b.subarray(off+30,data))!==name)fail('Limites ZIP invalidos.');
 ranges.push([off,end]);total+=size;c+=46+len;
 }
 ranges.sort((a,b)=>a[0]-b[0]);let pos=0;
 for(const [a,z] of ranges){if(a!==pos)fail('Entradas ZIP sobrepostas ou extras.');pos=z}
 if(pos!==start||c!==e||total>MAX||!seen.has('tables.json')||!seen.has('manifest.json'))fail('Estrutura ZIP incompleta.');
 return seen;
}
async function readArchive(file,base){
 if(!file||file.size>MAX)fail('Escolha um ZIP de ate 200 MB.');
 const b=bytes(await file.arrayBuffer()),names=preflight(b),Zip=await loadZip(),zip=await Zip.loadAsync(b,{checkCRC32:true});
 const get=async n=>{const f=zip.file(n);if(!f)fail('Arquivo ausente: '+n);return f.async('uint8array')};
 const m=JSON.parse(dec.decode(await get('manifest.json')));
 if(!m||m.format!=='yespark-backup'||m.version!==1||m.source!==baseUrl(base))fail('Backup incompativel ou de outro projeto.');
 const t=await get('tables.json');if(await hash(t)!==m.tablesHash)fail('Integridade dos dados invalida.');
 const tables=JSON.parse(dec.decode(t));checkTables(tables);checkMedia(m.media);checkReferences(tables,m.media,base);
 if(names.size!==m.media.length+2)fail('Inventario ZIP divergente.');
 const files=new Map();
 for(const x of m.media){const data=await get('media/'+x.name);if(data.length!==x.size||imageType(data)!==x.type||await hash(data)!==x.sha256)fail('Integridade da imagem invalida: '+x.name);files.set(x.name,data)}
 return {manifest:m,tables,files};
}
function mount(ctx){
 const panel=document.getElementById('yespark-backup-panel');if(!panel)return;
 const status=panel.querySelector('[data-backup-status]'),input=panel.querySelector('input[type=file]');
 let busy=false,pending=null;
 let review=panel.querySelector('[data-backup-review]');
 if(!review){review=document.createElement('div');review.setAttribute('data-backup-review','');review.className='backup-review';review.hidden=true;status.after(review)}
 const say=t=>{status.textContent=t};
 const setBusy=on=>{busy=on;panel.querySelectorAll('button').forEach(b=>b.disabled=on);input.disabled=on;review.querySelectorAll('input').forEach(c=>c.disabled=on)};
 function requireAdmin(){if(!ctx.authorized()||!ctx.client())fail('Entre com uma conta administrativa conectada.');return ctx.client()}
 async function rpc(n,p){const {data,error}=await requireAdmin().rpc(n,p);if(error)throw Error(error.message);return data}
 const snapshot=()=>rpc('yespark_export_backup');
 async function download(name){const {data,error}=await requireAdmin().storage.from('yespark-media').download(name);if(error||!data)fail('Nao foi possivel baixar '+name);return bytes(await data.arrayBuffer())}
 const count=t=>TABLES.reduce((n,k)=>n+t[k].length,0);
 const summary=r=>Object.values(r).reduce((a,v)=>({inserted:a.inserted+v.inserted,skipped:a.skipped+v.skipped}),{inserted:0,skipped:0});
 function missingMedia(archive,live,needed){
 const existing=new Set(live.media.map(x=>x.name));
 return archive.manifest.media.filter(x=>needed.has(x.name)&&!existing.has(x.name));
 }
 async function checkSelectedMedia(archive,live,needed){
 const existing=new Set(live.media.map(x=>x.name));
 for(const x of archive.manifest.media)if(needed.has(x.name)&&existing.has(x.name)&&await hash(await download(x.name))!==x.sha256)fail('Imagem de registro selecionado já existe com conteúdo diferente: '+x.name+'. Nenhum arquivo será substituído.');
 }
 function clearReview(){review.innerHTML='';review.hidden=true}
 input.addEventListener('change',()=>{pending=null;clearReview()});
 function renderReview(missing,liveMedia){
 clearReview();
 if(!count(missing)&&!liveMedia.length)return;
 const intro=document.createElement('p');intro.className='hint';
 intro.textContent='Estes registros estão no backup, mas não existem hoje no site. Desmarque o que foi apagado de propósito, para não voltar.';
 review.appendChild(intro);
 for(const t of TABLES){
 const rows=missing[t];if(!rows.length)continue;
 const group=document.createElement('fieldset');group.className='backup-review-group';
 const legend=document.createElement('legend'),all=document.createElement('input');
 all.type='checkbox';all.checked=!OFF_BY_DEFAULT.has(t);all.setAttribute('data-backup-all',t);
 legend.append(all,' '+LABELS[t]+' ('+rows.length+')');group.appendChild(legend);
 if(OFF_BY_DEFAULT.has(t)){const w=document.createElement('p');w.className='helper';w.textContent='Começam desmarcadas: avaliações apagadas na moderação voltariam ao site. Marque só as que sumiram por engano.';group.appendChild(w)}
 let shown=0;
 const more=document.createElement('button');more.type='button';more.className='btn outline';
 function showNext(initial=false){
 const end=Math.min(shown+MAX_LIST,rows.length);
 for(const r of rows.slice(shown,end)){const label=document.createElement('label'),c=document.createElement('input');label.className='backup-review-row';c.type='checkbox';c.checked=initial&&all.checked;c.setAttribute('data-backup-row',t+':'+rowKey(t,r));label.append(c,' '+rowText(t,r));group.insertBefore(label,more)}
 shown=end;more.hidden=shown>=rows.length;more.textContent='Mostrar mais '+Math.min(MAX_LIST,rows.length-shown)+' ('+shown+'/'+rows.length+')';
 if(!initial)all.checked=false;
 }
 group.appendChild(more);showNext(true);
 more.addEventListener('click',()=>showNext(false));
 all.title='Marcar somente os registros exibidos';
 all.addEventListener('change',()=>group.querySelectorAll('[data-backup-row]').forEach(c=>{c.checked=all.checked}));
 review.appendChild(group);
 }
 if(liveMedia.length){const label=document.createElement('label'),check=document.createElement('input');label.className='backup-review-row';check.type='checkbox';check.checked=false;check.setAttribute('data-backup-live-media','');label.append(check,' Recuperar '+liveMedia.length+' imagens ausentes de cadastros que já existem');review.appendChild(label)}
 const apply=document.createElement('button');apply.type='button';apply.className='btn primary';apply.textContent='Restaurar selecionados';
 apply.addEventListener('click',()=>run('apply'));review.appendChild(apply);review.hidden=false;
 }
 function chosenKeys(){
 return new Set(Array.from(review.querySelectorAll('[data-backup-row]')).filter(c=>c.checked).map(c=>c.getAttribute('data-backup-row')));
 }
 async function run(action){
 if(busy||autoBusy)return;setBusy(true);let uploaded=0;
 try{
 requireAdmin();const base=ctx.base();
 if(action==='export'){
 say('Consultando todos os registros e arquivos...');
 const before=await snapshot(),archive=await buildArchive(before,base,download,(n,total)=>say('Baixando imagens: '+n+' de '+total+'...'));
 const after=await snapshot();if(JSON.stringify(before)!==JSON.stringify(after))fail('Dados alterados durante o backup. Tente novamente quando nao houver edicoes.');
 requireAdmin();
 const blob=new Blob([archive],{type:'application/zip'}),url=URL.createObjectURL(blob),a=document.createElement('a');
 a.href=url;a.download='yespark-backup-'+new Date().toISOString().replace(/[:.]/g,'-')+'.zip';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
 say('ZIP gerado: '+count(before.tables)+' registros e '+before.media.length+' imagens. Confira a pasta Downloads e guarde em local seguro.');
 return;
 }
 const file=input.files?.[0];
 if(!file)fail('Selecione um arquivo ZIP gerado pelo Yes! Park.');
 if(action!=='apply'){
 // Verificar e revisar: nada e gravado aqui.
 say('Verificando estrutura e integridade SHA-256...');
 const archive=await readArchive(file,base),live=await snapshot();
 say('Comparando com o que existe hoje...');
 const missing=missingRows(archive.tables,live.tables),media=missingMedia(archive,live,referencedMedia(live.tables,base));
 pending=action==='review'?{file,archive,live}:null;if(action==='review')renderReview(missing,media);else clearReview();
 const total=count(missing);
 if(!total&&!media.length){say('Backup válido. Nenhum registro ou imagem vinculada a cadastro atual precisa ser restaurado.');return}
 say('Backup válido. '+total+' registros do backup não existem hoje e '+media.length+ ' imagens de cadastros atuais estão faltando. '+(action==='review'?'Revise a lista abaixo e clique em "Restaurar selecionados".':'Clique em "Revisar e restaurar" para escolher o que volta.'));
 return;
 }
 if(!pending||pending.file!==file)fail('Clique em "Revisar e restaurar" de novo antes de restaurar.');
 const archive=pending.archive,live=await snapshot();
 if(JSON.stringify(live)!==JSON.stringify(pending.live)){pending=null;clearReview();fail('O catálogo mudou durante a revisão. Confira a lista novamente antes de restaurar.')}
 const missing=missingRows(archive.tables,live.tables),{tables,dropped}=selectRows(missing,live.tables,chosenKeys());
 const selected=referencedMedia(tables,base),needed=new Set(selected);
 if(review.querySelector('[data-backup-live-media]')?.checked)for(const name of referencedMedia(live.tables,base))needed.add(name);
 await checkSelectedMedia(archive,live,selected);
 const media=missingMedia(archive,live,needed);
 if(!count(tables)&&!media.length){say('Nenhum registro ou imagem marcado para restaurar.');return}
 const plan=summary(await rpc('yespark_restore_backup',{p_tables:tables,p_apply:false}));
 const left=dropped.ads+dropped.reviews+dropped.banners;
 const note=left?' '+left+' itens ligados a empresas desmarcadas ficarão de fora.':'';
 if(!confirm('Restaurar '+plan.inserted+' registros marcados e '+media.length+' imagens? Nada existente será sobrescrito.'+note))return;
 if(prompt('Digite RESTAURAR para confirmar:')!=='RESTAURAR'){say('Restauracao cancelada.');return}
 for(const x of media){
 requireAdmin();say('Restaurando imagens: '+uploaded+' de '+media.length+'...');
 const {error}=await requireAdmin().storage.from('yespark-media').upload(x.name,new Blob([archive.files.get(x.name)],{type:x.type}),{contentType:x.type,upsert:false});
 if(error)fail('Falha ao recuperar imagem '+x.name+'. Tente novamente sem sobrescrever.');
 uploaded++;
 }
 const result=summary(await rpc('yespark_restore_backup',{p_tables:tables,p_apply:true}));
 const unchosen=count(missing)-count(tables);
 say('Restauracao concluida: '+result.inserted+' registros adicionados, '+uploaded+' imagens recuperadas e '+unchosen+' registros do backup deixados de fora.');
 pending=null;clearReview();input.value='';await ctx.onRestore();
 }catch(e){say((e?.message||'Operacao indisponivel.')+(uploaded?' '+uploaded+' imagens foram recuperadas antes da falha; repetir e seguro.':''));}
 finally{setBusy(false)}
 }
 const autoList=panel.querySelector('[data-auto-backup-listing]'),autoButton=panel.querySelector('[data-auto-backup-list]');
 let autoBusy=false;
 const uuid=s=>typeof s==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(s);
 const statusNames={ready:'Concluído',queued:'Na fila',running:'Em execução',failed:'Falhou'};
 const showAuto=t=>{if(autoList)autoList.textContent=t};
 async function fetchAuto(){
  if(autoBusy||busy||!autoList)return;autoBusy=true;autoButton.disabled=true;
  showAuto('Consultando cópias privadas...');
  try{
   const jobs=await rpc('yespark_auto_backup_status');
   requireAdmin();if(!Array.isArray(jobs))fail('Resposta de backup inválida.');
   autoList.replaceChildren();
   if(!jobs.length){showAuto('Ainda não há cópias automáticas.');return}
   for(const j of jobs){
    const row=document.createElement('div');row.className='admin-row';
    const line=document.createElement('p'),date=new Date(j.completed_at||j.created_at);
    line.textContent=(Number.isNaN(date.getTime())?'Data indisponível':date.toLocaleString('pt-BR'))+' — '+(statusNames[j.status]||'Indisponível')+(j.status==='ready'?' · '+Number(j.media_count||0)+' imagens':'');
    row.appendChild(line);
    if(j.status==='ready'&&uuid(j.id)){
     const button=document.createElement('button');button.type='button';button.className='btn outline';button.textContent='Baixar ZIP';
     button.addEventListener('click',async()=>{
      if(busy||autoBusy)return;autoBusy=true;button.disabled=true;autoButton.disabled=true;
      try{
       const {data,error}=await requireAdmin().storage.from('yespark-backups').download(j.id+'.zip');
       if(error||!data)fail('Não foi possível baixar a cópia.');
       await readArchive(data,ctx.base());requireAdmin();
       const url=URL.createObjectURL(data),a=document.createElement('a');
       a.href=url;a.download='yespark-auto-'+date.toISOString().slice(0,19).replace(/:/g,'-')+'.zip';
       document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
       say('Cópia automática baixada e validada. Guarde-a fora do Supabase.');
      }catch(e){say(e?.message||'Falha ao baixar cópia.')}
      finally{autoBusy=false;button.disabled=false;autoButton.disabled=false}
     });row.appendChild(button);
    }
    autoList.appendChild(row);
   }
  }catch(e){showAuto(e?.message||'Não foi possível consultar os backups.')}
  finally{autoBusy=false;autoButton.disabled=false}
 }
 if(autoButton&&autoList)autoButton.addEventListener('click',fetchAuto);
 panel.querySelector('[data-backup-export]').addEventListener('click',()=>run('export'));
 panel.querySelector('[data-backup-verify]').addEventListener('click',()=>run('verify'));
 panel.querySelector('[data-backup-restore]').addEventListener('click',()=>run('review'));
}
global.YesparkBackup={mount,buildArchive,readArchive,preflight,missingRows,selectRows,referencedMedia,rowKey};
})(typeof window!=='undefined'?window:globalThis);
