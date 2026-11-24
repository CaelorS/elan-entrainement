import {illustrationFor} from './exercise-illustrations';
import type {Exercise} from './types';
export const illustrationCache='elan-illustrations-bd-v1';
let active:Promise<void>|null=null;
// Download the account's illustrations in the background, without blocking a workout.
export function cacheIllustrations(catalogue:Exercise[]){
 if(!('caches' in globalThis)||!navigator.onLine)return Promise.resolve();
 if(active)return active;
 active=(async()=>{
  const cache=await caches.open(illustrationCache);
  const urls=[...new Set(catalogue.map(illustrationFor).filter(Boolean).map(art=>import.meta.env.BASE_URL+'exercise-illustrations-bd/'+art!.file))];
  let cursor=0;
  await Promise.all([0,1].map(async()=>{while(cursor<urls.length){const url=urls[cursor++];try{if(await cache.match(url))continue;const response=await fetch(url);if(response.ok&&response.headers.get('content-type')?.startsWith('image/'))await cache.put(url,response)}catch{/* Offline/quota failures retry on the next visit. */}}}));
 })().catch(()=>{}).finally(()=>{active=null});
 return active;
}
