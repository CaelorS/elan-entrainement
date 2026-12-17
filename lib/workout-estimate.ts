import type {Run,Task,Session} from './types.ts';
import {measureFor,estimatedSeconds,hasLoad,isInsertTask,isGuided} from './activity.ts';

export const ESTIMATE_VERSION=1;
export const EXECUTION_COEFFICIENT_WINDOW=20;
export const boundExecutionCoefficient=(a:number|undefined)=>!Number.isFinite(a)||a!<.3||a!>2?1:Math.min(1.5,Math.max(.5,a!));
const safeCoefficient=boundExecutionCoefficient;
const correction=(base:number,floor:number,a=1)=>Math.ceil(Math.max(0,floor,base*safeCoefficient(a)));
const needsValidation=(t:Task)=>!isGuided(t)&&!(measureFor(t.ex,t.entry)==='duration'&&!hasLoad(t.ex));
const effort=(t:Task,floor=false)=>floor?(measureFor(t.ex,t.entry)==='duration'?t.seconds:0):estimatedSeconds(t);
function validation(t:Task,next?:Task){return needsValidation(t)?next?.kind==='rest'?Math.min(8,next.seconds):8:0}
function preparation(tasks:Task[],i:number,transition:number){
 const t=tasks[i];
 // Loaded subsequent sets launched manually have no preparation countdown.
 return !hasLoad(t.ex)||isGuided(t)||!tasks.slice(0,i).some(x=>x.kind==='set'&&x.ex.id===t.ex.id)||['rest','review'].includes(tasks[i-1]?.kind)?transition:0;
}
function sliceEstimate(tasks:Task[],start:number,transition:number,floor=false,initialCredit?:number){
 let total=0;
 for(let i=start;i<tasks.length;i++){
  const t=tasks[i],prev=tasks[i-1];
  if(t.kind==='set')total+=preparation(tasks,i,transition)+effort(t,floor)+validation(t,tasks[i+1]);
  else if(t.kind==='rest'){
   const credit=i===start&&initialCredit!==undefined?initialCredit:prev?.kind==='set'?validation(prev,t):0;
   total+=Math.max(0,t.seconds-credit,(t.fillers??[]).reduce((s,f)=>s+effort(f,floor),0));
  }else if(prev?.kind!=='rest')total+=8; // Automatic exit from rest skips the review screen.
 }
 return total;
}
export function taskEstimate(tasks:Task[],transition=5,coefficient=1){
 const base=sliceEstimate(tasks,0,transition),floor=sliceEstimate(tasks,0,transition,true);
 return {base,floor,seconds:correction(base,floor,coefficient)};
}
export function executionCoefficient(history:Session[]){
 const seen=new Set<string>();
 const samples=[...history].sort((a,b)=>b.heure_fin.localeCompare(a.heure_fin)).filter(s=>{
  if(seen.has(s.seance_uuid))return false;seen.add(s.seance_uuid);
  const m=s.estimation;
  if(s.duree_inconnue||m?.version!==ESTIMATE_VERSION||!m.eligible||!Number.isFinite(m.base_s)||m.base_s<=0)return false;
  // Exclude forgotten timers before selecting the twenty latest usable sessions.
  // Use the frozen theoretical estimate, never today's edited programme or the
  // personalized estimate (which would feed the coefficient back into itself).
  const recorded=m.source==='historique_reconstitue'?m.ecoule_s:m.actif_s;
  if(recorded>2*m.base_s)return false;
  if(m.source==='historique_reconstitue')return m.reconstruction_version===1&&m.actif_s===null&&m.pauses_s===null&&Number.isFinite(m.ecoule_s)&&m.ecoule_s>0&&Number.isFinite(m.ecoule_s/m.base_s);
  return s.statut==='terminee'&&Number.isFinite(m.actif_s)&&m.actif_s>0&&Number.isFinite(m.actif_s/m.base_s)&&Number.isFinite(m.pauses_s)&&m.pauses_s>=0;
 }).slice(0,EXECUTION_COEFFICIENT_WINDOW);
 const raw=samples.length?samples.reduce((n,s)=>{const m=s.estimation!;return n+(m.source==='historique_reconstitue'?m.ecoule_s:m.actif_s)/m.base_s},0)/samples.length:1;
 return {value:boundExecutionCoefficient(raw),samples:samples.length};
}
export function activeWorkoutSeconds(run:Run,now=Date.now()){
 return Math.max(0,((run.finishedAt??run.pausedAt??now)-run.startedAt)/1000-(run.pausedSeconds??0));
}
export function learningMeasurement(run:Run,status:Session['statut'],now:number):Session['estimation']{
 if(run.estimateVersion!==ESTIMATE_VERSION||!run.estimateBaseSeconds)return undefined;
 const planned=run.tasks.flatMap(t=>t.kind==='set'?[{t,filler:isInsertTask(t)}]:t.kind==='rest'?(t.fillers??[]).map(t=>({t,filler:true})):[]);
 // Multiset matching catches skipped sides/sets, even when an exercise occurs twice.
 const counts=new Map<string,number>();
 const key=(id:string,index:number,side:string,approach:boolean,filler:boolean,warmup:boolean)=>JSON.stringify([id,index,side,approach,filler,warmup]);
 for(const r of run.rows){const k=key(r.exercice_id,r.index_serie,r.cote,r.approche,!!r.intercalaire,!!r.echauffement);counts.set(k,(counts.get(k)??0)+1)}
 const complete=planned.every(({t,filler})=>{const k=key(t.ex.id,t.index,t.side,t.approach,filler,!!t.warmup),n=counts.get(k)??0;counts.set(k,n-1);return n>0});
 const end=run.finishedAt??now;
 const pauses=(run.pausedSeconds??0)+(run.pausedAt!==null?Math.max(0,(end-run.pausedAt)/1000):0);
 return {version:ESTIMATE_VERSION,base_s:run.estimateBaseSeconds,actif_s:activeWorkoutSeconds(run,now),pauses_s:pauses,coefficient:safeCoefficient(run.executionCoefficient),eligible:status==='terminee'&&!run.estimateExcluded&&complete};
}
export function remainingWorkoutSeconds(run:Run,now=Date.now()){
 if(run.phase==='BILAN')return 0;
 const at=run.pausedAt??now,transition=run.transitionSeconds??5,task=run.tasks[run.cursor];if(!task)return 0;
 const residual=(floor:boolean)=>{
  const clock=(deadline:number|null|undefined)=>Math.max(0,((deadline??at)-at)/1000);
  const inRest=run.phase==='REST'||run.phase==='ISOMETRIC'&&run.setupPhase==='REST';
  let current=0,credit: number|undefined;
  if(inRest){
   const work=(task.fillers??[]).slice(run.fillerIndex).reduce((s,f,i)=>s+(i===0&&run.fillerDeadline!==null?clock(run.fillerDeadline):effort(f,floor)),0);
   current=Math.max(clock(run.deadline),work);
  }else if(run.phase==='VALIDATION'){
   const remaining=clock(run.deadline);
   current=run.restDeadline!==undefined?Math.min(remaining,clock(run.restDeadline)):remaining;
   credit=run.tasks[run.cursor+1]?.kind==='rest'?Math.max(0,(at-run.phaseAt)/1000)+current:undefined;
  }else if(run.phase==='REVIEW')current=clock(run.deadline);
  else{
   const futureValidation=validation(task,run.tasks[run.cursor+1]);
   const activeEffort=run.phase==='EXECUTION'?run.deadline!==null?clock(run.deadline):Math.max(0,effort(task,floor)-(at-(run.executionAt??run.phaseAt))/1000):effort(task,floor);
   const prep=run.phase==='COUNTDOWN'?clock(run.deadline):run.phase==='CHARGE'||run.phase==='ISOMETRIC'?transition:0;
   current=prep+activeEffort+futureValidation;
  }
  return current+sliceEstimate(run.tasks,run.cursor+1,transition,floor,credit);
 };
 return correction(residual(false),residual(true),run.executionCoefficient);
}
