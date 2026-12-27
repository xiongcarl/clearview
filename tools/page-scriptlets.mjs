// uBO scriptlets AdGuard Scriptlets has no equivalent for: editing JSON a page parses or downloads
// (json-edit family) and keeping a page from fetching untouched functions out of a fresh iframe
// (trusted-prevent-dom-bypass). Behaviour follows uBlock Origin; the path engine is uBO's own
// (tools/vendor/ubo-jsonpath.mjs). All rules of a page share one hook per API instead of one each.
// GPL-3.0-or-later.
import {readFile} from 'node:fs/promises';
import {JSONPath} from './vendor/ubo-jsonpath.mjs';
const engine=(await readFile(new URL('./vendor/ubo-jsonpath.mjs',import.meta.url),'utf8')).replace(/^\/\*[\s\S]*?\*\/\s*/,'').replace(/\/\*\*[\s\S]*?\*\//,'').replace('export class','class').trim();
if(!engine.startsWith('class JSONPath'))throw new Error('Unexpected JSONPath source');

function setup(JSONPath){
  const hooked=new Set(),rules={parse:[],fetch:[],xhr:[]};
  const parse=JSON.parse,stringify=JSON.stringify;
  const pattern=text=>{
    const expect=!text.startsWith('!');if(!expect)text=text.slice(1);
    const regex=/^\/(.+)\/([gimsu]*)$/.exec(text);if(!regex)return value=>value.includes(text)===expect;
    const compiled=new RegExp(regex[1],regex[2].replace('g',''));return value=>compiled.test(value)===expect;
  };
  // Every step is optional: a page must get its original data whenever something is off.
  const edit=(list,value)=>{let result,changed=false;for(const rule of list){try{const after=rule.path.apply(changed?result:value);if(after!==undefined){result=after;changed=true;}}catch{}}return changed?{value:result}:null;};
  const editLines=(list,text)=>{
    let changed=false;
    const lines=text.split('\n').map(line=>{let value;try{value=parse(line);}catch{return line;}if(typeof value!=='object' || value===null)return line;const after=edit(list,value);if(!after)return line;changed=true;return stringify(after.value);});
    return changed?lines.join('\n'):text;
  };
  const hooks={
    parse(){
      JSON.parse=new Proxy(parse,{apply(target,self,args){
        const value=Reflect.apply(target,self,args);if(typeof value!=='object' || value===null)return value;
        const text=args[0],list=rules.parse.filter(rule=>!rule.test || typeof text!=='string' || rule.test(text));
        const after=list.length?edit(list,value):null;return after?after.value:value;
      }});
    },
    fetch(){
      window.fetch=new Proxy(window.fetch,{apply(target,self,args){
        const promise=Reflect.apply(target,self,args);let list=[];
        try{const url=args[0] instanceof Request?args[0].url:String(args[0]);list=rules.fetch.filter(rule=>rule.test(url));}catch{}
        if(!list.length)return promise;
        return promise.then(async before=>{
          try{
            const value=await before.clone().json();if(typeof value!=='object' || value===null)return before;
            const edited=edit(list,value);if(!edited)return before;
            const after=new Response(stringify(edited.value),{status:before.status,statusText:before.statusText,headers:before.headers});
            for(const key of ['ok','redirected','type','url'])Object.defineProperty(after,key,{value:before[key]});
            return after;
          }catch{return before;}
        });
      }});
    },
    xhr(){
      const requests=new WeakMap();
      window.XMLHttpRequest=class extends window.XMLHttpRequest{
        open(method,url,...rest){
          let list=[];try{const address=String(url);list=rules.xhr.filter(rule=>rule.test(address));}catch{}
          if(list.length)requests.set(this,{list});else requests.delete(this);
          return super.open(method,url,...rest);
        }
        get response(){
          const original=super.response,request=requests.get(this);
          if(!request || original===null || original===undefined || original==='')return original;
          // Text grows while it downloads; an edited copy is kept until it does.
          if(request.original===original)return request.edited;
          let edited=original;
          try{
            const whole=request.list.filter(rule=>!rule.lines),lines=request.list.filter(rule=>rule.lines);
            if(typeof original==='string'){
              if(whole.length && this.readyState===4){const after=edit(whole,parse(original));if(after)edited=stringify(after.value);}
              if(lines.length)edited=editLines(lines,edited);
            }else if(whole.length && this.responseType==='json')edited=edit(whole,original)?.value ?? original;
          }catch{}
          request.original=original;request.edited=edited;return edited;
        }
        get responseText(){const text=super.responseText,edited=requests.has(this)?this.response:text;return typeof edited==='string'?edited:text;}
      };
    }
  };
  return {
    // args: where ('parse', 'fetch', 'xhr' or 'xhr-lines'), JSON path, pattern for the text or address
    clearviewJsonEdit(source,args){
      const [where,query,match]=args,kind=where==='xhr-lines'?'xhr':where;
      const path=JSONPath.create(query);if(!path.valid || !rules[kind])return;
      rules[kind].push({path,lines:where==='xhr-lines',test:match?pattern(match):kind==='parse'?null:()=>true});
      if(!hooked.has(kind)){hooked.add(kind);hooks[kind]();}
    },
    // args: path of an insertion method, properties ('' hands out the page's own window)
    clearviewFrameGuard(source,args){
      const [method,properties='']=args,names=method.split('.'),last=names.pop();let owner=window;for(const name of names)owner=owner?.[name];
      if(typeof owner?.[last]!=='function')return;
      const inside='iframe,frame,object',find=Element.prototype.querySelectorAll,findInFragment=DocumentFragment.prototype.querySelectorAll;
      owner[last]=new Proxy(owner[last],{apply(target,self,values){
        const frames=new Set();
        for(const value of values){
          if(value instanceof HTMLElement){if(value.matches(inside))frames.add(value);for(const frame of find.call(value,inside))frames.add(frame);}
          else if(value instanceof DocumentFragment)for(const frame of findInFragment.call(value,inside))frames.add(frame);
        }
        const result=Reflect.apply(target,self,values);
        for(const frame of frames){
          try{
            const view=frame.contentWindow;if(!view || (view.location.href!=='about:blank' && view.location.href!==location.href))continue;
            if(!properties){Object.defineProperty(frame,'contentWindow',{configurable:true,get(){try{void view.location.href;}catch{return view;}return window;}});continue;}
            for(const property of properties.split(/\s+/)){const chain=property.split('.'),name=chain.pop();let from=window,to=view;for(const step of chain){from=from[step];to=to[step];}to[name]=from[name];}
          }catch{} // A cross-origin frame has nothing to borrow.
        }
        return result;
      }});
    }
  };
}
// Library source: both entry points share the engine and the hooks. A page can get the library
// twice (registered script plus first-visit injection); the marker keeps each rule from running again.
export const pageScriptletNames=['clearviewJsonEdit','clearviewFrameGuard'];
export const pageScriptletSource=`Object.fromEntries(Object.entries((${setup})((()=>{${engine}\nreturn JSONPath;})())).map(([name,run])=>[name,(source,args)=>{const id=source.uniqueId+name+JSON.stringify(args),seen=Window.prototype.toString;if(seen[id])return;Object.defineProperty(seen,id,{value:true});run(source,args);}]))`;

// uBO name and arguments to a record, or null when the rule has a form that is not supported.
export function pageScriptlet(name,args){
  if(name==='trusted-prevent-dom-bypass')return args.length>=1 && args.length<=2 && /^[\w.]+$/.test(args[0]) && /^[\w. ]*$/.test(args[1] || '')?{implementation:'clearviewFrameGuard',args:args[1]?args:[args[0]]}:null;
  const kind=name.match(/^(trusted-)?json(l?)-edit(?:-(fetch|xhr)-response)?$/);if(!kind)return undefined;
  const [,trusted,lines,response]=kind,[query,key,value,...rest]=args;
  if(rest.length || !query || (lines && response!=='xhr'))return null;
  const path=JSONPath.create(query);if(!path.valid || (path.value!==undefined && !trusted))return null;
  // Only the address can be matched; "method:POST" and similar pairs are left out.
  if(key!==undefined && (key!==(response?'propsToMatch':'matches') || !value || (response && /\s|^[\w-]+:(?!\/\/)/.test(value))))return null;
  return {implementation:'clearviewJsonEdit',args:[response?response+(lines?'-lines':''):'parse',query,...(value?[value]:[])]};
}
