import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
const script=await readFile(new URL('../public/sw.js',import.meta.url),'utf8');
test('a PWA update waits for every window, and never activates while a workout is active',async()=>{
 const handlers:Record<string,Function>={},sent:any[]=[];let skipped=0;
 const self={location:{href:'https://example.org/elan-entrainement/sw.js',origin:'https://example.org'},addEventListener:(event:string,handler:Function)=>handlers[event]=handler,skipWaiting:async()=>{skipped++},clients:{matchAll:async()=>['one','two'].map(id=>({id,url:'https://example.org/elan-entrainement/',postMessage:(message:unknown)=>sent.push({id,message})})),claim:async()=>{}}};
 vm.runInNewContext(script,{self,URL,crypto:{randomUUID:()=>String(sent.length)},caches:{open:async()=>({addAll:async()=>{}})}});
 async function dispatch(event:string,data:any){const pending:Promise<unknown>[]=[];handlers[event]({...data,waitUntil:(p:Promise<unknown>)=>pending.push(p)});await Promise.all(pending)}
 await dispatch('install',{});assert.equal(skipped,0);
 await dispatch('message',{data:{type:'REQUEST_UPDATE'}});let requestId=sent[0].message.requestId;
 await dispatch('message',{source:{id:'one'},data:{type:'UPDATE_READY',requestId,safe:true}});assert.equal(skipped,0);
 await dispatch('message',{source:{id:'two'},data:{type:'UPDATE_READY',requestId,safe:false}});assert.equal(skipped,0);
 await dispatch('message',{data:{type:'REQUEST_UPDATE'}});requestId=sent[2].message.requestId;
 for(const id of ['one','two'])await dispatch('message',{source:{id},data:{type:'UPDATE_READY',requestId,safe:true}});
 assert.equal(skipped,1);
 let intercepted=false;handlers.fetch({request:{url:'https://example.supabase.co/rest/v1/elan_programs',method:'GET'},respondWith:()=>{intercepted=true}});assert.equal(intercepted,false);
});

test('navigation uses the release-specific HTML even when a mutable index is stale',async()=>{
 const handlers:Record<string,Function>={};let response:Promise<string>|undefined;const lookups:string[]=[];
 const self={location:{href:'https://example.org/elan-entrainement/sw.js',origin:'https://example.org'},addEventListener:(event:string,handler:Function)=>handlers[event]=handler};
 vm.runInNewContext(script.replace("const SHELL='';","const SHELL='/elan-entrainement/app-shell-new.html';"),{self,URL,caches:{open:async()=>({match:async(key:string)=>{lookups.push(key);return key.endsWith('app-shell-new.html')?'new HTML':'stale HTML'}})}});
 handlers.fetch({request:{url:'https://example.org/elan-entrainement/',method:'GET',mode:'navigate'},respondWith:(p:Promise<string>)=>{response=p}});
 assert.equal(await response,'new HTML');assert.deepEqual(lookups,['/elan-entrainement/app-shell-new.html']);
});

test('the standalone icon board is served as an asset instead of the app shell',async()=>{
 const handlers:Record<string,Function>={};let matched='';
 const self={location:{href:'https://example.org/elan-entrainement/sw.js',origin:'https://example.org'},addEventListener:(event:string,h:Function)=>handlers[event]=h};
 vm.runInNewContext(script.replace('const CORE=[];',"const CORE=['/elan-entrainement/workout-icons/catalogue.html'];"),{self,URL,caches:{open:async()=>({match:async(path:string)=>{matched=path;return 'board'}})}});
 let response:Promise<unknown>|undefined;
 handlers.fetch({request:{method:'GET',mode:'navigate',url:'https://example.org/elan-entrainement/workout-icons/catalogue.html'},respondWith:(p:Promise<unknown>)=>response=p});
 assert.equal(await response,'board');assert.equal(matched,'/elan-entrainement/workout-icons/catalogue.html');
});

test('illustrations are cached after download and available offline, without caching error pages',async()=>{
 const handlers:Record<string,Function>={},saved=new Map<string,Response>();let online=true,requests=0;
 const self={location:{href:'https://example.org/elan-entrainement/sw.js',origin:'https://example.org'},addEventListener:(event:string,h:Function)=>handlers[event]=h};
 vm.runInNewContext(script,{self,URL,caches:{open:async()=>({match:async(path:string)=>saved.get(path),put:async(path:string,response:Response)=>saved.set(path,response)})},fetch:async()=>{requests++;if(!online)throw Error('offline');return new Response('image',{headers:{'content-type':'image/png'}})}});
 const url='https://example.org/elan-entrainement/exercise-illustrations-bd/squat.png';let response:Promise<Response>|undefined;
 const get=async()=>{handlers.fetch({request:{method:'GET',url},respondWith:(r:Promise<Response>)=>response=r});return response!};
 assert.equal((await get()).status,200);online=false;assert.equal((await get()).status,200);assert.equal(requests,1);assert.equal(saved.size,1);
});
