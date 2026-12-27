// Settings changed in one place must survive a save made in another; the picker must start on
// tabs older than the extension; a hidden element can be brought back from the popup.
// Isolated Chrome and a loopback page only. GPL-3.0-or-later.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import os from 'node:os';
import path from 'node:path';
const root=path.resolve(process.argv[2] || fileURLToPath(new URL('../extension/',import.meta.url)));
const profile=await mkdtemp(path.join(os.tmpdir(),'clearview-sync-'));
const server=createServer((req,res)=>{res.setHeader('Content-Type','text/html');res.end('<!doctype html><title>Fixture</title><h1>Page</h1><div id="first">First box</div><div id="second">Second box</div>');});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const port=server.address().port;
const child=spawn(process.env.AD_SHIELD_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--no-first-run','--no-default-browser-check','--disable-background-networking','--remote-debugging-port=0','--enable-unsafe-extension-debugging','--no-proxy-server','--host-resolver-rules=MAP *.example.test 127.0.0.1',`--user-data-dir=${profile}`,'about:blank'],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));let ws,seq=0,failed=0,passed=0;const pending=new Map();
const send=(method,params={},sessionId)=>new Promise((resolve,reject)=>{const id=++seq;const timer=setTimeout(()=>{pending.delete(id);reject(Error('Timeout '+method));},20000);pending.set(id,{resolve,reject,timer});ws.send(JSON.stringify({id,method,params,sessionId}));});
async function run(s,expression){const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,userGesture:true},s);if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails).slice(0,600));return r.result.value;}
async function attach(url){const {targetId}=await send('Target.createTarget',{url});return {targetId,s:(await send('Target.attachToTarget',{targetId,flatten:true})).sessionId};}
async function until(s,expression,tries=80){for(let i=0;i<tries;i++){if(await run(s,expression).catch(()=>false))return true;await sleep(75);}return false;}
function check(name,actual,expected){try{assert.deepEqual(actual,expected);passed++;console.log('ok   '+name);}catch{failed++;console.log('FAIL '+name+': '+JSON.stringify(actual)+' instead of '+JSON.stringify(expected));}}
try{
  let endpoint;for(let i=0;i<100 && !endpoint;i++){try{endpoint=(await readFile(path.join(profile,'DevToolsActivePort'),'utf8')).trim().split('\n');}catch{await sleep(100);}}
  ws=new WebSocket(`ws://127.0.0.1:${endpoint[0]}${endpoint[1]}`);await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});
  ws.onmessage=e=>{const m=JSON.parse(e.data),p=pending.get(m.id);if(!p)return;clearTimeout(p.timer);pending.delete(m.id);m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result);};
  const url=`http://site.example.test:${port}/`;
  const old=await attach(url);await until(old.s,"document.readyState==='complete'");
  const {id}=await send('Extensions.loadUnpacked',{path:root});const base=`chrome-extension://${id}/`;
  const options=await attach(base+'options.html');await until(options.s,"document.getElementById('save') && !document.getElementById('save').disabled && !!settings");
  const other=await attach(base+'popup.html');await until(other.s,"!!settings && !document.getElementById('enabled').disabled");
  const store=()=>run(other.s,"chrome.storage.local.get('settings').then(x=>x.settings)");
  // Another surface (popup, menu, picker) writes the whole settings object.
  const change=patch=>run(other.s,`chrome.runtime.sendMessage({type:'GET_SETTINGS'}).then(r=>chrome.runtime.sendMessage({type:'SET_SETTINGS',settings:{...r.settings,...${patch}}})).then(r=>r.ok)`);
  const saveOptions=async()=>{await run(options.s,"document.getElementById('save').click()");await sleep(300);await until(options.s,"!busy");};

  await change(`{whitelist:['paused.example']}`);await sleep(400);
  check('an untouched settings page shows the change',await run(options.s,"document.getElementById('whitelist').value"),'paused.example');

  await run(options.s,"{const box=document.getElementById('blockDomains');box.value='blocked.example';box.dispatchEvent(new Event('change',{bubbles:true}));}");
  await change(`{whitelist:['paused.example','second.example'],cosmeticRules:[{host:'site.example.test',selector:'#first'}]}`);await sleep(400);
  check('an edit in progress is not overwritten',await run(options.s,"document.getElementById('blockDomains').value"),'blocked.example');
  await saveOptions();let saved=await store();
  check('saving keeps the edit',saved.blockDomains,['blocked.example']);
  check('saving keeps a site paused meanwhile',saved.whitelist,['paused.example','second.example']);
  check('saving keeps an element hidden meanwhile',saved.cosmeticRules,[{host:'site.example.test',selector:'#first'}]);

  await run(options.s,"{const box=document.getElementById('whitelist');box.value='second.example';box.dispatchEvent(new Event('change',{bubbles:true}));}");
  await change(`{whitelist:['paused.example','second.example','third.example']}`);await sleep(300);await saveOptions();
  check('a removal and an addition both hold',(await store()).whitelist,['second.example','third.example']);

  // The popup of a tab that was open before the extension: the picker must still start.
  await send('Target.activateTarget',{targetId:old.targetId});
  const started=await run(other.s,`(async()=>{const tab=(await chrome.tabs.query({})).find(x=>x.url===${JSON.stringify(url)});activeTab=tab;host='site.example.test';render();window.close=()=>{globalThis.closed_=true;};document.getElementById('message').textContent='';document.getElementById('picker').click();for(let i=0;i<40 && !globalThis.closed_ && !document.getElementById('message').textContent;i++)await new Promise(r=>setTimeout(r,75));return globalThis.closed_?'started':document.getElementById('message').textContent;})()`);
  check('picker starts on a tab older than the extension',started,'started');
  check('picker is on the page',await run(old.s,"!!document.getElementById('ad-shield-picker-root')"),true);

  // Bring back the last hidden element from the popup.
  await change(`{cosmeticRules:[{host:'site.example.test',selector:'#first'},{host:'site.example.test',selector:'#second'},{host:'elsewhere.example',selector:'#first'}]}`);
  const page=await attach(url);const shown=id=>`getComputedStyle(document.getElementById('${id}')).display!=='none'`;
  await until(page.s,"document.readyState==='complete' && !("+shown('second')+")");
  await run(other.s,"request('GET_SETTINGS').then(r=>{({settings,info}=r);render();})");
  check('undo is offered',await run(other.s,"!!document.getElementById('undoHide') && !document.getElementById('undoHide').hidden"),true);
  await run(other.s,"document.getElementById('undoHide')?.click()");
  check('the last hidden element returns without a reload',await until(page.s,shown('second'),40),true);
  check('earlier hidden elements stay hidden',await run(page.s,shown('first')),false);
  check('rules of other sites are untouched',(await store()).cosmeticRules,[{host:'site.example.test',selector:'#first'},{host:'elsewhere.example',selector:'#first'}]);
  console.log(`${passed} passed, ${failed} failed`);
}finally{child.kill();server.close();await sleep(500);await rm(profile,{recursive:true,force:true}).catch(()=>{});}
process.exit(failed?1:0);
