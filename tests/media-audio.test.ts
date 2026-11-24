import test from 'node:test';
import assert from 'node:assert/strict';
import {MediaWorkoutAudio,prefersMediaAudio} from '../lib/media-audio.ts';

test('iPhone uses unlocked media players through long automatic exercises, sides and recovery',async t=>{
 t.mock.timers.enable({apis:['setTimeout','Date'],now:1000});
 const players:Player[]=[],calls:{player:Player;src:string;at:number}[]=[];
 let gesture=true;
 class Player {
  src='';paused=true;ended=false;preload='';volume=1;onended:(()=>void)|null=null;onerror:(()=>void)|null=null;unlocked=false;
  constructor(){players.push(this)}setAttribute(){}
  play(){assert.ok(gesture||this.unlocked,'every player must be unlocked by the Start gesture');this.unlocked=true;this.paused=false;this.ended=false;calls.push({player:this,src:this.src,at:Date.now()});return Promise.resolve()}
  pause(){this.paused=true}finish(){this.ended=true;this.paused=true;this.onended?.()}
 }
 t.mock.method(globalThis,'fetch',async()=>new Response(new Blob(['voice'],{type:'audio/mp4'})));
 const original=Object.getOwnPropertyDescriptor(globalThis,'Audio');Object.defineProperty(globalThis,'Audio',{value:Player,configurable:true});
 const engine=new MediaWorkoutAudio();
 const flush=async()=>{for(let i=0;i<20;i++)await Promise.resolve()};
 try{
  const unlocking=engine.unlock();assert.equal(calls.length,2,'both players start before the first await');gesture=false;assert.equal(await unlocking,true);
  players.forEach(p=>p.finish());calls.length=0;
  await engine.preload(['suspension','left','right']);
  const first=engine.announce(['suspension','left']);await flush();assert.equal(calls.length,1);
  const firstName=calls[0].src;players[1].finish();await flush();assert.equal(calls.length,2,'side waits for name to end');assert.notEqual(calls[1].src,firstName);players[1].finish();await first;
  calls.length=0;
  // A two-minute suspension and a seven-minute sun salutation need no further tap.
  for(const seconds of [120,420]){
   const deadline=Date.now()+seconds*1000;
   engine.schedule([deadline,deadline],'voice');
   t.mock.timers.tick((seconds-3)*1000);t.mock.timers.tick(1000);t.mock.timers.tick(1000);
   assert.deepEqual(calls.slice(-3).map(c=>c.at),[deadline-3000,deadline-2000,deadline-1000]);
   engine.cancelCountdowns(true);assert.equal(players[0].paused,false,'phase cleanup preserves the cue already playing');
   t.mock.timers.tick(1000);
  }
  assert.equal(calls.length,6,'coincident deadlines do not double the three cues');
  const right=engine.announce(['suspension','right']);await flush();players[1].finish();await flush();players[1].finish();await right;
  calls.length=0;engine.schedule([Date.now()+5000],'voice');engine.cancelCountdowns();t.mock.timers.tick(5000);assert.equal(calls.length,0,'pause cancels future beeps');
  engine.schedule([Date.now()+5000],'silent');t.mock.timers.tick(5000);assert.equal(calls.length,0);
  const obsolete=engine.announce(['suspension','left']);await flush();engine.stopVoice();await obsolete;assert.equal(players[1].onended,null,'skip cannot play the old side');
  calls.length=0;engine.test();t.mock.timers.tick(300);assert.equal(calls.length,2,'sound test emits exactly two cues');
 }finally{engine.close();if(original)Object.defineProperty(globalThis,'Audio',original);else delete (globalThis as any).Audio}
});

test('media rejection is reported instead of a silent success and unlock cannot hang the workout',async t=>{
 t.mock.timers.enable({apis:['setTimeout'],now:1000});
 let reject=true;class Player{paused=true;ended=false;src='';onended=null;setAttribute(){}pause(){}play(){return reject?Promise.reject(new DOMException('blocked','NotAllowedError')):new Promise<void>(()=>{})}}
 const original=Object.getOwnPropertyDescriptor(globalThis,'Audio');Object.defineProperty(globalThis,'Audio',{value:Player,configurable:true});
 const errors:string[]=[],engine=new MediaWorkoutAudio(message=>errors.push(message));
 try{assert.equal(await engine.unlock(),false);assert.equal(errors.length,1);reject=false;const pending=engine.unlock();t.mock.timers.tick(3000);assert.equal(await pending,false)}
 finally{engine.close();if(original)Object.defineProperty(globalThis,'Audio',original);else delete (globalThis as any).Audio}
});

test('iPhone and touch iPad select media; desktop and Android retain Web Audio',t=>{
 const original=Object.getOwnPropertyDescriptor(globalThis,'navigator');
 try{for(const [userAgent,platform,maxTouchPoints,expected] of [['iPhone','iPhone',5,true],['Macintosh','MacIntel',5,true],['Macintosh','MacIntel',0,false],['Android','Linux',5,false]] as const){Object.defineProperty(globalThis,'navigator',{value:{userAgent,platform,maxTouchPoints},configurable:true});assert.equal(prefersMediaAudio(),expected)}}
 finally{if(original)Object.defineProperty(globalThis,'navigator',original)}
});
