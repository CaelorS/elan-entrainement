// Reuse media elements unlocked by the Start button on iOS. WebKit can leave
// AudioContext silent after a PWA resumes even while its state says "running":
// https://bugs.webkit.org/show_bug.cgi?id=291892
export function prefersMediaAudio(){
 return typeof navigator!=='undefined'&&(/iPad|iPhone|iPod/.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
}
function wave(hz:number,duration:number){
 const rate=16000,length=Math.ceil(rate*duration),bytes=new Uint8Array(44+length*2),view=new DataView(bytes.buffer);
 const text=(at:number,value:string)=>{for(let i=0;i<value.length;i++)bytes[at+i]=value.charCodeAt(i)};
 text(0,'RIFF');view.setUint32(4,36+length*2,true);text(8,'WAVE');text(12,'fmt ');view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,rate,true);view.setUint32(28,rate*2,true);view.setUint16(32,2,true);view.setUint16(34,16,true);text(36,'data');view.setUint32(40,length*2,true);
 for(let i=0;i<length;i++){const seconds=i/rate,envelope=Math.min(1,seconds/.01,Math.max(0,(duration-seconds)/.03));view.setInt16(44+i*2,Math.round(Math.sin(2*Math.PI*hz*seconds)*envelope*10485),true)}
 return 'data:audio/wav;base64,'+btoa(Array.from(bytes,b=>String.fromCharCode(b)).join(''));
}
const silent=()=>wave(0,.05);
export class MediaWorkoutAudio {
 private tone:HTMLAudioElement;
 private speech:HTMLAudioElement;
 private timers=new Set<ReturnType<typeof setTimeout>>();
 private clips=new Map<string,string>();
 private loading=new Map<string,Promise<void>>();
 private generation=0;
 private played:number[]=[];
 private enabled=false;
 private toneUrl=wave(750,.14);
 private finishUrl=wave(1200,.25);
 private cancelSpeech:(()=>void)|null=null;
 private fail:(message:string)=>void;
 constructor(fail:(message:string)=>void=()=>{}){
  this.fail=fail;
  this.tone=new Audio();this.speech=new Audio();
  for(const player of [this.tone,this.speech]){player.preload='auto';player.setAttribute('playsinline','');player.volume=1}
 }
 async unlock(){
  this.enabled=true;
  // Both play() calls must happen synchronously inside the user's gesture.
  const plays=[this.tone,this.speech].map(player=>{if(!player.paused&&!player.ended)return Promise.resolve();if(!player.onended)player.src=silent();return player.play()});
  let timeout:ReturnType<typeof setTimeout>|undefined;
  try{return await Promise.race([Promise.all(plays).then(()=>true),new Promise<boolean>(resolve=>{timeout=setTimeout(()=>resolve(false),3000)})])}
  catch(error){this.error(error);return false}finally{clearTimeout(timeout)}
 }
 private error(error:unknown){if(this.enabled&&(error as {name?:string})?.name!=='AbortError')this.fail('Le son a été bloqué. Touche « Réactiver le son » pour le relancer.')}
 async preload(ids:string[]){await Promise.allSettled([...new Set(ids)].map(id=>this.load(id)))}
 private async load(id:string){
  if(this.clips.has(id))return;
  if(this.loading.has(id))return this.loading.get(id);
  const pending=(async()=>{const response=await fetch((import.meta.env?.BASE_URL??'/elan-entrainement/')+'audio/'+id+'.m4a',{signal:AbortSignal.timeout(8000)});if(!response.ok)throw Error('Audio unavailable');this.clips.set(id,URL.createObjectURL(await response.blob()))})();
  this.loading.set(id,pending);try{await pending}finally{this.loading.delete(id)}
 }
 cancelCountdowns(preserveStarted=false){for(const timer of this.timers)clearTimeout(timer);this.timers.clear();if(!preserveStarted)this.tone.pause()}
 schedule(deadlines:number[],audio:string){
  this.cancelCountdowns(true);if(!this.enabled||audio==='silent')return;
  const now=Date.now(),cues=new Set<number>();this.played=this.played.filter(at=>at>now-1000);
  for(const deadline of deadlines)for(const seconds of [3,2,1]){const at=deadline-seconds*1000;if(at>=now-120&&!this.played.some(previous=>Math.abs(previous-at)<100))cues.add(at)}
  const planned:number[]=[];
  for(const at of [...cues].sort((a,b)=>a-b)){if(planned.some(other=>Math.abs(other-at)<100))continue;planned.push(at);const timer=setTimeout(()=>{this.timers.delete(timer);if(!this.enabled||Date.now()-at>250)return;this.played.push(at);this.playTone(false)},Math.max(0,at-now));this.timers.add(timer)}
 }
 playTone(finish=false){if(!this.enabled)return;this.tone.src=finish?this.finishUrl:this.toneUrl;void this.tone.play().catch(error=>this.error(error))}
 test(){this.playTone();const timer=setTimeout(()=>{this.timers.delete(timer);this.playTone(true)},300);this.timers.add(timer)}
 stopVoice(){this.generation++;this.cancelSpeech?.();this.cancelSpeech=null;this.speech.pause();this.speech.onended=null;this.speech.onerror=null}
 async announce(ids:string[],fallbackText?:string,delay=0){
  this.stopVoice();const generation=this.generation;
  await this.preload(ids);if(generation!==this.generation||!this.enabled)return;
  if(!ids.length||ids.some(id=>!this.clips.has(id))){if(fallbackText&&typeof speechSynthesis!=='undefined'){const utterance=new SpeechSynthesisUtterance(fallbackText);utterance.lang='fr-FR';utterance.rate=.95;speechSynthesis.speak(utterance)}return}
  if(delay)await new Promise(resolve=>setTimeout(resolve,delay*1000));
  for(const id of ids){
   if(generation!==this.generation||!this.enabled)return;
   const played=await new Promise<boolean>(resolve=>{
    let settled=false;const done=(ok:boolean)=>{if(settled)return;settled=true;this.speech.onended=null;this.speech.onerror=null;this.cancelSpeech=null;resolve(ok)};
    this.cancelSpeech=()=>done(false);this.speech.onended=()=>done(true);this.speech.onerror=()=>{this.error(Error('Audio unavailable'));done(false)};
    this.speech.src=this.clips.get(id)!;void this.speech.play().catch(error=>{if(!settled){this.error(error);done(false)}});
   });
   if(!played)return;
  }
 }
 close(){this.enabled=false;this.cancelCountdowns();this.stopVoice();this.played=[]}
}
