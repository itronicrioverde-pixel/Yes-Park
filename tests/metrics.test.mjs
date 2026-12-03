import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const script=readFileSync('js/metrics.js','utf8'),html=readFileSync('index.html','utf8'),app=readFileSync('js/app.js','utf8');
const g={URLSearchParams,URL};vm.runInNewContext(script,g);
const m=g.YesparkMetrics;
let n=0;function test(name,fn){fn();n++;console.log('PASS '+name)}
test('campaign allowlist',()=>{assert.equal(m.source('?origem=grupo'),'grupo');assert.equal(m.source('?origem=foo@example.test'),'direto')});
test('coarse device types',()=>{assert.equal(m.device('iPhone'),'iphone');assert.equal(m.device('Macintosh',5),'iphone');assert.equal(m.device('Android Linux'),'android');assert.equal(m.device('Windows'),'desktop')});
test('category allowlist, never free text',()=>{assert.equal(m.categoryEvent('Elétrica'),'cat_eletrica');assert.equal(m.categoryEvent('Limpeza'),'cat_limpeza');assert.equal(m.categoryEvent('nome@example.test'),null)});
test('active time bounded by idle and visibility',()=>{assert.equal(m.elapsed(0,60000,0,true),60000);assert.equal(m.elapsed(60000,180000,0,true),30000);assert.equal(m.elapsed(0,60000,0,false),0);assert.equal(m.elapsed(90001,180000,0,true),0)});
test('duration format',()=>assert.equal(m.duration(185),'3m 5s'));
test('hidden panel and consent by default',()=>{assert(html.includes('id="yp-metrics-panel" hidden'));assert(html.includes('id="yp-metrics-choice"'));assert(html.includes('data-metrics-no'));assert(html.indexOf('metrics.js')<html.indexOf('js/app.js'))});
test('app hooks and privacy policy',()=>{new Function(app);assert(app.includes('metrics?.start()'));assert(app.includes('metrics?.stop()'));assert(app.includes("metrics?.event('search_'+kind)"));assert(app.includes('Métricas opcionais do piloto'));assert(!script.includes('p_query:'))});
console.log('Total: '+n+' passed');