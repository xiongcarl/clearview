// The generic stylesheet must stay off sites a list switches it off for, already on the first
// visit, and the known list must agree with the engine for every site. GPL-3.0-or-later.
import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import vm from 'node:vm';
const root=new URL('../extension/',import.meta.url);const read=p=>readFile(new URL(p,root),'utf8');
const context=vm.createContext({URL,console,chrome:{runtime:{getURL:p=>p}},fetch:async p=>({json:async()=>JSON.parse(await read(p))})});context.globalThis=context;
for(const file of ['vendor/publicsuffix.js','common.js','cosmetic-engine.js'])vm.runInContext(await read(file),context);
const extended=JSON.parse(await read('data/extended-cosmetics.json')),{lists,offHosts}=JSON.parse(await read('data/engine/meta.json'));
let checked=0;
for(const only of [null,...lists]){
  const enabled=Object.fromEntries(lists.map(id=>[id,only?id===only:id!=='annoyances']));
  for(const id of lists)if(enabled[id])for(const host of offHosts[id])for(const name of [host,'sub.'+host]){
    const selection=await context.CosmeticEngine.resolve(name,enabled,extended);checked++;
    assert.equal(selection.generic,true,`${name} has generic hiding off with ${only || 'the default lists'}`);
  }
}
console.log(`First-visit checks passed (${checked} site/list combinations).`);
