import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
const require=createRequire(import.meta.url);
globalThis.JSZip=require('../js/vendor/jszip-3.10.1.min.js');
if(!globalThis.crypto)globalThis.crypto=webcrypto;
await import('../js/backup.js');
const {buildArchive,readArchive}=globalThis.YesparkBackup;
const origin='https://example.supabase.co';
const data={listing_categories:[],listings:[],ads:[],banners:[],reviews:[],site_settings:[],legal_contact:[]};
const name='logos/qa.webp',img=new Uint8Array([82,73,70,70,4,0,0,0,87,69,66,80,1,2,3]);
const snap={tables:{...data,listings:[{id:'qa',image_url:origin+'/storage/v1/object/public/yespark-media/'+name}]},media:[{name,size:img.length,type:'image/webp'}]};
let count=0;
async function test(label,fn){await fn();console.log('PASS '+label);count++}
let archive;
await test('export and ZIP round-trip',async()=>{archive=await buildArchive(snap,origin,async()=>img);const a=await readArchive(new Blob([archive]),origin);assert.deepEqual(a.tables,snap.tables);assert.deepEqual(a.files.get(name),img)});
await test('empty catalog round-trip',async()=>{const a=await buildArchive({tables:data,media:[]},origin,()=>{throw Error('unexpected download')});assert.equal((await readArchive(new Blob([a]),origin)).files.size,0)});
await test('corrupt ZIP rejected',async()=>{const b=archive.slice();b[40]^=1;await assert.rejects(readArchive(new Blob([b]),origin))});
await test('another project rejected',async()=>assert.rejects(readArchive(new Blob([archive]),'https://other.supabase.co')));
await test('missing media rejected',async()=>assert.rejects(buildArchive({...snap,media:[]},origin,async()=>img)));
await test('invalid media type rejected',async()=>assert.rejects(buildArchive(snap,origin,async()=>new Uint8Array(img.length))));
await test('unsafe media path rejected',async()=>assert.rejects(buildArchive({tables:data,media:[{name:'../bad.webp',size:img.length,type:'image/webp'}]},origin,async()=>img)));
await test('compressed archive rejected',async()=>{const zip=new JSZip();zip.file('manifest.json','a'.repeat(1000));zip.file('tables.json','b'.repeat(1000));const b=await zip.generateAsync({type:'uint8array',compression:'DEFLATE'});await assert.rejects(readArchive(new Blob([b]),origin))});
await test('unexpected archive file rejected',async()=>{const zip=new JSZip();zip.file('manifest.json','{}');zip.file('tables.json','{}');zip.file('unexpected.txt','x');const b=await zip.generateAsync({type:'uint8array',compression:'STORE'});await assert.rejects(readArchive(new Blob([b]),origin))});
await test('hash tampering rejected',async()=>{const zip=await JSZip.loadAsync(archive);zip.file('tables.json',JSON.stringify(data));const b=await zip.generateAsync({type:'uint8array',compression:'STORE'});await assert.rejects(readArchive(new Blob([b]),origin))});
await test('app and backup syntax and HTML integration',async()=>{new Function(readFileSync('js/app.js','utf8'));new Function(readFileSync('js/backup.js','utf8'));const h=readFileSync('index.html','utf8');assert(h.includes('id="yespark-backup-panel"'));assert(h.includes('js/backup.js?v=20261203-restore-auto3'));assert(h.indexOf('js/backup.js')<h.indexOf('js/app.js'));assert(h.includes('data-auto-backup-listing'));assert(readFileSync('js/backup.js','utf8').includes('yespark_auto_backup_status'))});
const {missingRows,selectRows,referencedMedia,rowKey}=globalThis.YesparkBackup;
const L=id=>({id,name:'Empresa '+id,kind:'empresa',category:'X',image_url:''});
await test('restore lists only what is missing today',async()=>{
 const archive={...data,listings:[L('a'),L('b')],reviews:[{id:'r1',listing_id:'a',display_name:'Ana',comment:'otimo servico',stars:5,status:'approved'}],listing_categories:[{kind:'empresa',name:'Bares'}],site_settings:[{key:'show_home_promos',value:true}]};
 const live={...data,listings:[L('a')],listing_categories:[{kind:'empresa',name:'bares'}],site_settings:[{key:'show_home_promos',value:false}]};
 const m=missingRows(archive,live);
 assert.deepEqual(m.listings.map(r=>r.id),['b']);
 assert.deepEqual(m.reviews.map(r=>r.id),['r1']);
 assert.equal(m.listing_categories.length,0,'category comparison ignores case like the unique index');
 assert.equal(m.site_settings.length,0,'existing setting is never listed');
});
await test('unchecked rows are not restored (deleted review stays deleted)',async()=>{
 const missing={...data,listings:[L('b')],reviews:[{id:'r1',listing_id:'a'}]};
 const live={...data,listings:[L('a')]};
 const {tables}=selectRows(missing,live,new Set(['listings:b']));
 assert.deepEqual(tables.listings.map(r=>r.id),['b']);
 assert.equal(tables.reviews.length,0);
 assert.deepEqual(Object.keys(tables).sort(),Object.keys(data).sort(),'RPC still receives the 7 tables');
});
await test('items of an unchecked company are left out instead of breaking the restore',async()=>{
 const missing={...data,listings:[L('b')],ads:[{id:'ad1',listing_id:'b'}],reviews:[{id:'r2',listing_id:'b'}],banners:[{id:'bn1',target_id:'b'},{id:'bn2',target_id:null}]};
 const chosen=new Set(['ads:ad1','reviews:r2','banners:bn1','banners:bn2']);
 const {tables,dropped}=selectRows(missing,{...data,listings:[]},chosen);
 assert.equal(tables.ads.length,0);assert.equal(tables.reviews.length,0);
 assert.deepEqual(tables.banners.map(r=>r.id),['bn2']);
 assert.deepEqual(dropped,{ads:1,reviews:1,banners:1});
 const kept=selectRows(missing,{...data,listings:[L('b')]},chosen);
 assert.equal(kept.tables.ads.length,1,'kept when the company already exists');
});
await test('only images used by restored or existing records are uploaded',async()=>{
 const u=n=>origin+'/storage/v1/object/public/yespark-media/'+n;
 const names=referencedMedia({...data,listings:[{id:'a',image_url:u('logos/a.webp'),profile_image_url:u('perfil/a%20b.webp')}],ads:[{id:'x',image_url:'https://outro.site/x.png'}]},origin);
 assert.deepEqual([...names].sort(),['logos/a.webp','perfil/a b.webp']);
 assert.equal(rowKey('listing_categories',{kind:'servico',name:'Pintor'}),'servico|pintor');
});
await test('Supabase library is served from the site, not from a CDN',async()=>{
 const app=readFileSync('js/app.js','utf8'),rec=readFileSync('recuperar.html','utf8');
 assert(!/cdn\.jsdelivr\.net/.test(app)&&!/cdn\.jsdelivr\.net/.test(rec));
 assert(app.includes("./js/vendor/supabase-js-2.57.0.umd.js")&&rec.includes('./js/vendor/supabase-js-2.57.0.umd.js'));
 assert(readFileSync('js/vendor/supabase-js-2.57.0.umd.js','utf8').length>100000);
});
await test('review only restores explicit keys, including with more than 300 records',async()=>{
 const rows=Array.from({length:450},(_,i)=>L(String(i)));
 const result=selectRows({...data,listings:rows},data,new Set(['listings:0','listings:449']));
 assert.deepEqual(result.tables.listings.map(r=>r.id),['0','449']);
});
console.log('Total: '+count+' passed');
