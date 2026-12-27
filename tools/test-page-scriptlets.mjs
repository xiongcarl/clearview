// JSON-edit fixes in a real browser: ads are taken out of parsed and downloaded data, everything
// else reaches the page unchanged. All requests are answered here; no real site is contacted.
// Usage: node tools/test-page-scriptlets.mjs [extension folder]. GPL-3.0-or-later.
import assert from 'node:assert/strict';import {spawn} from 'node:child_process';import {mkdtemp,readFile,rm} from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import {fileURLToPath} from 'node:url';
import {pageScriptlet} from './page-scriptlets.mjs';
let passed=0,failed=0;const check=(name,actual,expected)=>{try{assert.deepEqual(actual,expected);passed++;console.log('ok   '+name);}catch{failed++;console.log('FAIL '+name+': '+JSON.stringify(actual)+' instead of '+JSON.stringify(expected));}};
// Which rule forms are accepted.
check('assignment needs a trusted rule',pageScriptlet('json-edit',['.a=1']),null);
check('trusted assignment',pageScriptlet('trusted-json-edit',['.a=1']),{implementation:'clearviewJsonEdit',args:['parse','.a=1']});
check('address filter',pageScriptlet('json-edit-fetch-response',['.a','propsToMatch','/graphql']),{implementation:'clearviewJsonEdit',args:['fetch','.a','/graphql']});
check('method filter is refused',pageScriptlet('json-edit-fetch-response',['.a','propsToMatch','method:POST /x']),null);
check('broken path is refused',pageScriptlet('json-edit',['.a[?']),null);
check('other scriptlets are left alone',pageScriptlet('set-constant',['a','1']),undefined);

const root=path.resolve(process.argv[2] || fileURLToPath(new URL('../extension/',import.meta.url)));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));const profile=await mkdtemp(path.join(os.tmpdir(),'clearview-json-'));
const chrome=spawn(process.env.AD_SHIELD_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--remote-debugging-port=0','--enable-unsafe-extension-debugging','--no-first-run','--disable-background-networking',`--user-data-dir=${profile}`,'about:blank'],{stdio:'ignore'});
let lines;for(let i=0;i<100 && !lines;i++){try{lines=(await readFile(path.join(profile,'DevToolsActivePort'),'utf8')).trim().split('\n');}catch{await sleep(100);}}
const ws=new WebSocket(`ws://127.0.0.1:${lines[0]}${lines[1]}`);await new Promise(r=>ws.onopen=r);
let seq=0;const pending=new Map(),listeners=[];
const send=(method,params={},sessionId)=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params,sessionId}));});
ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.method)listeners.forEach(l=>l(m));const p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p.reject(new Error(JSON.stringify(m.error))):p.resolve(m.result);}};

const pad='x'.repeat(1200);
const feed={data:{viewer:{news_feed:{edges:[{category:'ORGANIC',node:{id:'friend'}},{category:'ORGANIC',node:{id:'page'}},{category:'ORGANIC',node:{id:'group'}}]}}},pad};
const graphql=[{data:{category:'ORGANIC',node:{id:'friend2'}}},{data:{category:'SPONSORED',node:{id:'ad2'}}},{label:'end',path:'a/b'}].map(x=>JSON.stringify(x)).join('\n');
const answers={
  '/graphql':graphql,
  '/api/get-urls':JSON.stringify({result:{PlayAds:true,AssetURLs:['https://cdn.example/a.m3u8']}}),
  '/youtubei/v1/get_watch':JSON.stringify({itemSectionRenderer:{contents:[{adSlotRenderer:{}},{videoRenderer:{id:'v'}}]}}),
  '/plain':'not json'
};
const page=script=>`<!doctype html><title>t</title><body><script>${script}</script>`;
const pages={
  'www.facebook.com':page(`window.out=(async()=>{
    const feed=JSON.parse(${JSON.stringify(JSON.stringify(feed))}).data.viewer.news_feed.edges.map(x=>x.node?.id ?? null);
    const nodes=JSON.parse(${JSON.stringify(JSON.stringify({nodes:[{id:'story'},{id:'promo',sponsored_data:{x:1}}],pad}))}).nodes.map(x=>x.id);
    const small=JSON.parse('{"a":[1,null,"/"]}');
    const text=await new Promise(done=>{const x=new XMLHttpRequest();x.open('POST','/graphql');x.onload=()=>done(x.responseText);x.send();});
    const other=await new Promise(done=>{const x=new XMLHttpRequest();x.open('GET','/plain');x.onload=()=>done([x.responseText,x.status,x instanceof XMLHttpRequest]);x.send();});
    const frame=document.createElement('iframe');document.body.append(frame);const guarded=frame.contentWindow.JSON.parse===JSON.parse;
    let error='';try{JSON.parse('{bad');}catch(e){error=e.name;}
    return {feed,nodes,small,lines:text.split('\\n').map(x=>JSON.parse(x)),other,guarded,error};})()`),
  'www.litv.tv':page(`window.out=fetch('/api/get-urls',{method:'POST'}).then(async r=>({url:r.url,ok:r.ok,type:r.headers.get('content-type'),body:await r.json()})).then(async a=>({...a,plain:await (await fetch('/plain')).text()}))`),
  'www.hk01.com':page(`window.out=Promise.resolve(JSON.parse('{"runtimeConfig":{"enableShieldScript":true,"lang":"zh"}}'))`),
  'm.youtube.com':page(`window.out=fetch(new Request('/youtubei/v1/get_watch')).then(r=>r.json())`),
  'www.iqiyi.com':page(`function defaultTrace(){} window.qyMesh=window.qyMesh||{};Object.assign(window.qyMesh,{preload:{Page_recommend_1:{response:{items:[{video:[{adverts:[1],data:[{ad:1},{name:'show'}]}]}]}}}});window.out=Promise.resolve(window.qyMesh.preload.Page_recommend_1.response.items[0].video[0])`),
  'www.example.com':page(`window.out=Promise.resolve({ads:JSON.parse('{"runtimeConfig":{"enableShieldScript":true},"ads":1}'),xhr:XMLHttpRequest.toString().includes('native code')})`)
};
try{
  await send('Extensions.loadUnpacked',{path:root});await sleep(3500);
  async function visit(host){
    const {targetId}=await send('Target.createTarget',{url:'about:blank'});const {sessionId:s}=await send('Target.attachToTarget',{targetId,flatten:true});
    await send('Page.enable',{},s);await send('Fetch.enable',{patterns:[{urlPattern:'*'}]},s);
    listeners.push(m=>{if(m.method!=='Fetch.requestPaused' || m.sessionId!==s)return;const url=new URL(m.params.request.url);const api=answers[url.pathname];send('Fetch.fulfillRequest',{requestId:m.params.requestId,responseCode:200,responseHeaders:[{name:'content-type',value:api===undefined?'text/html':'application/json'}],body:Buffer.from(api ?? (url.pathname==='/'?pages[host]:'')).toString('base64')},s).catch(()=>{});});
    const read=async()=>{const r=await send('Runtime.evaluate',{expression:'window.out',awaitPromise:true,returnByValue:true},s);return r.exceptionDetails?{error:r.exceptionDetails.exception?.description}:r.result.value;};
    let result;for(const _ of [1,2]){await send('Page.navigate',{url:`https://${host}/`},s);await sleep(1500);result ||= {};result.first ??= await read();result.last=await read();}
    await send('Target.closeTarget',{targetId});return result;
  }
  const [facebook,litv,hk01,youtube,iqiyi,plain]=await Promise.all(Object.keys(pages).map(visit));
  const fb=facebook.first;
  check('Facebook: ordinary posts in the page data stay',fb.feed,['friend','page','group']);
  check('Facebook: node with sponsored data is removed',fb.nodes,['story']);
  check('Facebook: small data is untouched',fb.small,{a:[1,null,'/']});
  check('Facebook: sponsored line in later downloads is emptied',fb.lines,[{data:{category:'ORGANIC',node:{id:'friend2'}}},{data:{category:'SPONSORED'}},{label:'end',path:'a/b'}]);
  check('Facebook: other requests are untouched',fb.other,['not json',200,true]);
  check('Facebook: a new frame cannot bypass it',fb.guarded,true);
  check('Facebook: parse errors still reach the page',fb.error,'SyntaxError');
  check('LiTV: ads off, stream address and response details kept',litv.last,{url:'https://www.litv.tv/api/get-urls',ok:true,type:'application/json',body:{result:{PlayAds:false,AssetURLs:['https://cdn.example/a.m3u8']}},plain:'not json'});
  check('HK01: anti-blocking script off, the rest kept',hk01.last,{runtimeConfig:{enableShieldScript:false,lang:'zh'}});
  check('Mobile YouTube: ad slot removed, video kept',youtube.first,{itemSectionRenderer:{contents:[{videoRenderer:{id:'v'}}]}});
  check('iQIYI: adverts emptied, show kept',iqiyi.last,{adverts:[],data:[{name:'show'}]});
  check('a site without such rules is not touched',plain.last,{ads:{runtimeConfig:{enableShieldScript:true},ads:1},xhr:true});
  console.log(`${passed} passed, ${failed} failed`);
}finally{ws.close();chrome.kill('SIGTERM');await sleep(500);await rm(profile,{recursive:true,force:true}).catch(()=>{});}
process.exit(failed?1:0);
