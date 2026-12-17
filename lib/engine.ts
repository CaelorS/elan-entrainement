import {deloadTasks,type WorkoutReduction} from './deload.ts';
import {explicitPauses} from './pause-slots.ts';
import {hasFinalRest} from './final-rest.ts';
import {taskEstimate,executionCoefficient,learningMeasurement} from './workout-estimate.ts';
import {approachSets} from './approaches.ts';
import {normalizeModel} from './legacy-formats.ts';
import {hasAngle,measureFor,hasWeight,hasLoad,distanceFor,estimatedSeconds,isInsertTask,isGuided,manualLoadStep} from './activity.ts';
import type {Program,Model,Entry,Exercise,Task,Session,Run,Row,Feedback} from './types.ts';
export const AUTO_VALIDATE_SECONDS=8;
export const uid=()=>crypto.randomUUID();
export const localDate=(d=new Date())=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
export const fmtTime=(seconds:number)=>`${Math.floor(Math.max(0,seconds)/60).toString().padStart(2,'0')}:${Math.floor(Math.max(0,seconds)%60).toString().padStart(2,'0')}`;
export const fmt=(n:number)=>new Intl.NumberFormat('fr-FR',{maximumFractionDigits:1}).format(n);
const mode=(a:number[])=>a.reduce((best,v)=>a.filter(x=>x===v).length>a.filter(x=>x===best).length?v:best,a[0]??0);
export function suggest(ex:Exercise,entry:Entry,sid:string,history:Session[],now=Date.now()){
 const all=history.filter(s=>s.statut==='terminee'&&s.series.some(r=>r.exercice_id===ex.id&&!r.approche&&!r.intercalaire&&!r.echauffement&&Number.isFinite(r.charge_kg)&&r.charge_applicable!==false)).sort((a,b)=>b.heure_debut.localeCompare(a.heure_debut));
 const latest=all[0];if(ex.reference_kg!==undefined&&(!latest||(ex.reference_at??0)>new Date(latest.heure_debut).getTime()))return {charge:ex.reference_kg,motif:'Référence personnalisée',reference:'Charge choisie dans la bibliothèque.'};if(!latest)return {charge:null,motif:'Première séance',reference:'Choisis une charge confortable.'};
 const rows=latest.series.filter(r=>r.exercice_id===ex.id&&!r.approche&&!r.intercalaire&&!r.echauffement&&Number.isFinite(r.charge_kg)&&r.charge_applicable!==false);
 if(!rows.length)return {charge:null,motif:'Charge non renseignée',reference:'Choisis une charge confortable.'};
 const ref=rows.at(-1)!.charge_kg;
 const fb=latest.retours.find(x=>x.exercice_id===ex.id)?.retour;
 const step=manualLoadStep(ex);
 const charge=Math.max(0,ref+(fb==='facile'?step:fb==='trop_dur'?-step:0));
 return {charge,motif:fb==='facile'?`En progression de ${fmt(charge-ref)} kg par rapport à la dernière fois`:fb==='trop_dur'?`En baisse de ${fmt(ref-charge)} kg par rapport à la dernière fois`:'Comme la dernière fois',reference:`${fmt(ref)} kg · ${latest.nom} · ${new Date(latest.heure_debut).toLocaleDateString('fr-FR',{day:'numeric',month:'short'})}`};
}
function sets(ex:Exercise,e:Entry,approach=false,factor=1,indexOffset=0):Task[]{
 ex=e.consigne!==undefined?{...ex,consigne:e.consigne}:ex;
 const measure=measureFor(ex,e),out:Task[]=[];
 for(let i=1;i<=e.series;i++)for(const side of e.cote?[e.cote]:ex.unilateral?['gauche','droite'] as const:['bilateral'] as const)
  out.push({id:uid(),kind:'set',ex,entry:e,index:i+indexOffset,side,approach,factor,reps:measure==='reps'?e.reps_max:0,seconds:measure==='duration'?(e.durees_s?.[i-1]??e.duree_s):0,warmup:e.echauffement??ex.categorie==='echauffement'});
 return out;
}
export function compile(model:Model,program:Program,reduced:WorkoutReduction=false,day=new Date().getDay(),scheduleFillers=true):Task[]{
 if(reduced==='deload')return deloadTasks(compile(model,program,false,day,scheduleFillers),model);
 model=normalizeModel(model);
 const catalogue=new Map(program.catalogue.map(e=>[e.id,e]));
 const active=model.exercices.filter(e=>day===-1||!e.jours||e.jours.includes(day));
 const main=active.filter(e=>!e.intercalaire_de.length&&catalogue.has(e.exercice_id)).sort((a,b)=>a.ordre-b.ordre);
 const out:Task[]=[],slots:Task[]=[];
 main.forEach((raw,blockIndex)=>{
  const ex=catalogue.get(raw.exercice_id)!;
  const e={...raw,series:reduced&&ex.categorie==='force'?Math.ceil(raw.series/2):raw.series};
  const approaches=approachSets(e);
  approaches.forEach((plan,i)=>{
   const tasks=sets(ex,{...e,mesure:'reps',series:1,reps_min:plan.repetitions,reps_max:plan.repetitions},true,plan.charge_pct/100,i).map(t=>({...t,approachCount:approaches.length}));
   out.push(...tasks);
   if(plan.repos_s>0){const rest:Task={...tasks.at(-1)!,id:uid(),kind:'rest',seconds:plan.repos_s,fillers:[]};out.push(rest);slots.push(rest)}
  });
  const work=sets(ex,e);
  work.forEach((task,i)=>{
   out.push(task);
   const finalInBlock=i===work.length-1;
   if(finalInBlock&&!hasFinalRest(e,model)||task.side==='gauche'&&!e.cote||e.repos_s<=0)return;
   const rest={...task,id:uid(),kind:'rest' as const,seconds:e.repos_s,fillers:[]};out.push(rest);slots.push(rest);
  });
  if((ex.categorie==='force'||hasAngle(ex))&&(measureFor(ex,e)!=='duration'||hasLoad(ex)||hasAngle(ex))&&blockIndex<main.length-1)out.push({id:uid(),kind:'review',ex,entry:e,index:e.series,side:'bilateral',approach:false,factor:1,reps:0,seconds:AUTO_VALIDATE_SECONDS});
 });
 if(!scheduleFillers)return out;
 if(model.pauses_explicites){
  for(const e of active.filter(e=>e.intercalaire_de.length&&e.pause)){
   const ex=catalogue.get(e.exercice_id);if(!ex)continue;
   const slot=slots.find(s=>s.entry.ordre===e.intercalaire_de[0]&&s.approach===e.pause!.approche&&s.index===e.pause!.index);
   if(slot)slot.fillers!.push(...sets(ex,e));
  }
  return out;
 }

 // One exercise per pause. Keep its sides/short holds together, but distribute long sets
 // (e.g. isometric holds) over separate pauses. Never create a post-session rest.
 const groups=active.filter(e=>e.intercalaire_de.length).flatMap(e=>{
  const ex=catalogue.get(e.exercice_id);if(!ex)return [];
  const tasks=sets(ex,e),maxRest=Math.max(0,...slots.filter(s=>e.intercalaire_de.includes(s.entry.ordre)).map(s=>s.seconds));
  const duration=tasks.reduce((n,t)=>n+estimatedSeconds(t),0);
  return duration<=maxRest&&ex.id!=='squat_isometrique'?[tasks]:Array.from({length:e.series},(_,i)=>tasks.filter(t=>t.index===i+1));
 }).filter(g=>g.length);
 const used=new Set<Task>();
 groups.sort((a,b)=>slots.filter(s=>a[0].entry.intercalaire_de.includes(s.entry.ordre)).length-slots.filter(s=>b[0].entry.intercalaire_de.includes(s.entry.ordre)).length||a[0].entry.ordre-b[0].entry.ordre);
 groups.forEach((group,i)=>{
  const free=slots.filter(s=>!used.has(s));if(!free.length)return;
  const preferred=free.filter(s=>group[0].entry.intercalaire_de.includes(s.entry.ordre));
  const candidates=preferred;if(!candidates.length)return;
  const target=(i+.5)*slots.length/groups.length-.5;
  const required=group.reduce((n,t)=>n+estimatedSeconds(t),0);candidates.sort((a,b)=>Number(b.seconds>=required)-Number(a.seconds>=required)||Math.abs(slots.indexOf(a)-target)-Math.abs(slots.indexOf(b)-target));
  const slot=candidates[0];used.add(slot);slot.fillers=group;
  // Isometric holds retain the prescribed recovery after the effort.
  if(group[0].ex.id==='squat_isometrique')slot.seconds=Math.max(slot.seconds,group.reduce((n,t)=>n+estimatedSeconds(t),0)+Math.max(90,group[0].entry.repos_s));
 });
 return out;
}
export function enter(run:Run,cursor:number,now=Date.now()):Run {
 const t=run.tasks[cursor];
 if(!t)return {...run,cursor,phase:'BILAN',deadline:null,pausedAt:null,restDeadline:undefined,restCursor:undefined,finishedAt:now,savedAt:now};
 const confirmed=run.confirmedLoads??[...new Set(run.rows.filter(r=>!r.intercalaire).map(r=>r.exercice_id))];
 const phase:Run['phase']=t.kind==='review'?'REVIEW':t.kind==='rest'?'REST':hasLoad(t.ex)&&!isGuided(t)?confirmed.includes(t.ex.id)?'READY':'CHARGE':'COUNTDOWN';
 const sec=phase==='REVIEW'?AUTO_VALIDATE_SECONDS:phase==='REST'?t.seconds:phase==='COUNTDOWN'?(run.transitionSeconds??5):0;
 const carriedRest=phase==='REST'&&run.restCursor===cursor?run.restDeadline:undefined;
 const f=t.fillers?.[0];
 const next:Run={...run,confirmedLoads:confirmed,cursor,phase,phaseAt:now,executionAt:undefined,executionEnd:undefined,duration_s:undefined,angle_deg:(f??t).entry.angle_deg,filler_reps:f?.reps,distance_m:distanceFor(t.ex,t.entry),deadline:carriedRest??(sec?now+sec*1000:null),restDeadline:phase==='REST'?carriedRest??now+t.seconds*1000:undefined,restCursor:phase==='REST'?cursor:undefined,pausedAt:null,reps:t.reps,setNote:'',rir:null,auto:true,fillerIndex:0,fillerAt:now,fillerDeadline:f?.seconds?now+f.seconds*1000:null,fillerDone:[],savedAt:now};
 // Every timed hand-off offers the user's chosen preparation time, including sides.
 const prepared=prepareIsometric(next);
 return prepared.phase==='COUNTDOWN'&&sec===0?startExecution(prepared,now):prepared;
}
export function confirmLoad(run:Run,now=Date.now()):Run {
 if(run.phase!=='CHARGE')return run;
 return {...run,confirmedLoads:[...new Set([...(run.confirmedLoads??[]),run.tasks[run.cursor].ex.id])],phase:'COUNTDOWN',phaseAt:now,deadline:now+(run.transitionSeconds??5)*1000};
}
export function startExecution(run:Run,now=Date.now()):Run {
 if(!['COUNTDOWN','READY'].includes(run.phase)||run.pausedAt!==null)return run;
 const task=run.tasks[run.cursor];
 return {...run,phase:'EXECUTION',phaseAt:now,executionAt:now,executionEnd:undefined,deadline:measureFor(task.ex,task.entry)==='duration'&&task.seconds?now+task.seconds*1000:null};
}
export function togglePause(run:Run,now=Date.now()):Run {
 if(run.pausedAt===null)return {...run,pausedAt:now};
 const delta=now-run.pausedAt,shift=(value?:number)=>value===undefined?undefined:value+delta;
 return {...run,pausedSeconds:(run.pausedSeconds??0)+delta/1000,pausedAt:null,phaseAt:run.phaseAt+delta,executionAt:shift(run.executionAt),executionEnd:shift(run.executionEnd),deadline:run.deadline===null?null:run.deadline+delta,restDeadline:shift(run.restDeadline),fillerAt:run.fillerAt+delta,fillerDeadline:run.fillerDeadline===null?null:run.fillerDeadline+delta};
}
export function restartTimer(run:Run,target:'activity'|'rest'='activity',now=Date.now()):Run {
 const task=run.tasks[run.cursor],at=run.pausedAt??now;
 if(run.phase==='REST'){
  if(target==='rest')return {...run,deadline:at+task.seconds*1000,restDeadline:at+task.seconds*1000};
  const filler=task.fillers?.[run.fillerIndex];
  return filler?.seconds?{...run,fillerAt:at,fillerDeadline:at+filler.seconds*1000}:run;
 }
 if(run.phase==='EXECUTION'&&task.seconds)return {...run,executionAt:at,phaseAt:at,deadline:at+task.seconds*1000};
 return run;
}
export function nextSet(run:Run){return run.tasks.slice(run.cursor+1).find(t=>t.kind==='set')}
export function isLastSet(run:Run){const task=run.tasks[run.cursor];return task?.kind==='set'&&task.entry.series>1&&!task.approach&&!isGuided(task)&&!run.tasks.slice(run.cursor+1).some(t=>t.kind==='set'&&t.ex.id===task.ex.id&&!t.approach&&!isInsertTask(t))}
export function workoutModel(model:Model,history:Session[],now=Date.now()):Model{if(model.id==='bloc_matin'&&![2,5].includes(new Date(now).getDay())){const yesterday=new Date(now);yesterday.setDate(yesterday.getDate()-1);const moved=new Set(history.filter(s=>s.statut==='terminee'&&s.date===localDate(yesterday)).flatMap(s=>s.series.filter(r=>r.intercalaire).map(r=>r.exercice_id)));model={...model,exercices:model.exercices.filter(e=>!moved.has(e.exercice_id))}}return model;}
export function makeRun(model:Model,program:Program,history:Session[],reduced:WorkoutReduction,transitionSeconds=5):Run{const now=Date.now();model=workoutModel(explicitPauses(model,program.catalogue),history,now);const tasks=compile(model,program,reduced);const isometricTargets=isometricSuggestions(tasks,model.id,history);const suggestions:Run['suggestions']={};const loads:Run['loads']={};const bands:Run['bands']={};for(const t of tasks){if(!hasLoad(t.ex)||suggestions[t.ex.id])continue;suggestions[t.ex.id]=suggest(t.ex,t.entry,model.id,history);if(suggestions[t.ex.id].charge!==null)loads[t.ex.id]=suggestions[t.ex.id].charge!;const previous=history.flatMap(s=>s.series).filter(r=>r.exercice_id===t.ex.id&&r.charge_libelle).at(-1);if(previous)bands[t.ex.id]=previous.charge_libelle;}
 const transition=Math.max(0,Math.min(60,Math.round(transitionSeconds)));
 const estimate=taskEstimate(tasks,transition),coefficient=executionCoefficient(history).value;
 return enter({estimateVersion:1,estimateBaseSeconds:estimate.base,executionCoefficient:coefficient,pausedSeconds:0,isometricTargets,transitionSeconds:Math.max(0,Math.min(60,Math.round(transitionSeconds))),uuid:uid(),model,tasks,cursor:0,phase:'COUNTDOWN',startedAt:now,phaseAt:now,deadline:null,pausedAt:null,rows:[],retours:{},loads,bands,reps:0,rir:null,auto:true,fillerIndex:0,fillerAt:now,fillerDeadline:null,fillerDone:[],suggestions,savedAt:now,rpe:null,note:'',reduced:reduced===true},0,now)}
export function taskLoad(run:Run,t:Task,barKg:number){if(!hasWeight(t.ex))return 0;const base=run.loads[t.ex.id]??0;if(!t.approach)return base;const minimum=t.ex.type_charge==='barre'?barKg:0;const step=t.ex.type_charge==='barre'?2:1;if(t.factor===0)return minimum;return Math.max(minimum,Math.round(base*t.factor/step)*step);}
export function completeExecution(run:Run,now=Date.now(),barKg=20,auto=false):Run {
 if(run.phase!=='EXECUTION'||run.pausedAt!==null)return run;
 const task=run.tasks[run.cursor],end=run.deadline?Math.min(now,run.deadline):now;
 const restCursor=run.tasks[run.cursor+1]?.kind==='rest'?run.cursor+1:undefined;
 const done={...run,phase:'VALIDATION' as const,phaseAt:now,executionEnd:end,duration_s:Math.max(0,Math.round((end-(run.executionAt??run.phaseAt))/1000)),deadline:now+AUTO_VALIDATE_SECONDS*1000,restCursor,restDeadline:restCursor===undefined?undefined:end+run.tasks[restCursor].seconds*1000,auto:true};
 // Timed bodyweight efforts already have their actual duration. Keep it editable
 // in the recap, without spending part of the recovery on a redundant form.
 if(isGuided(task)||measureFor(task.ex,task.entry)==='duration'&&!hasLoad(task.ex))return enter({...done,rows:[...done.rows,rowFor(done,task,barKg,auto,false,now)]},run.cursor+1,now);
 return done;
}
export function validateExecution(run:Run,barKg:number,auto=false,now=Date.now()):Run {
 if(run.phase!=='VALIDATION')return run;
 return enter({...run,rows:[...run.rows,rowFor(run,run.tasks[run.cursor],barKg,auto,false,now)]},run.cursor+1,now);
}
export function completeFiller(run:Run,barKg:number,auto=false,now=Date.now()):Run {
 const task=run.tasks[run.cursor],f=task?.fillers?.[run.fillerIndex];if(run.phase!=='REST'||run.pausedAt!==null||!f)return run;
 const next=task.fillers?.[run.fillerIndex+1];
 return prepareIsometric({...run,rows:[...run.rows,rowFor(run,f,barKg,auto,true,now)],fillerIndex:run.fillerIndex+1,filler_reps:next?.reps,angle_deg:next?.entry.angle_deg,fillerAt:now,fillerDeadline:next?.seconds?now+next.seconds*1000:null,fillerDone:[...run.fillerDone,f.id]});
}
export function rowFor(run:Run,t:Task,barKg:number,auto:boolean,filler=false,now=Date.now()):Row{
 const originalMeasure=measureFor(t.ex,t.entry),guided=filler||isGuided(t);
 const measure=t.warmup&&originalMeasure==='reps'?'execution':originalMeasure,start=filler?run.fillerAt:(run.executionAt??run.phaseAt);
 const elapsed=Math.max(0,Math.round(((filler?now:run.executionEnd??now)-start)/1000));
 return {commentaire:!filler&&!guided?run.setNote:undefined,angle_deg:t.ex.id==='squat_isometrique'?run.angle_deg:undefined,uuid:uid(),seance_uuid:run.uuid,date:localDate(new Date(run.startedAt)),heure_debut:new Date(start).toISOString(),seance_id:run.model.id,exercice_id:t.ex.id,index_serie:t.index,cote:t.side,charge_kg:guided?0:taskLoad(run,t,barKg),charge_applicable:!guided&&hasWeight(t.ex),charge_libelle:!guided&&hasLoad(t.ex)?run.bands[t.ex.id]??'':'',mesure:measure,distance_m:measure==='distance'?(filler?distanceFor(t.ex,t.entry):run.distance_m??distanceFor(t.ex,t.entry)):undefined,reps_prevues:measure==='reps'?t.reps:0,reps_faites:measure==='reps'?(filler?run.filler_reps??t.reps:run.reps):0,duree_s:measure==='duration'&&!filler?(run.duration_s??elapsed):elapsed,rir_ressenti:measure==='reps'&&!guided&&!t.approach?run.rir:null,approche:t.approach,valide_auto:auto,intercalaire:filler||isInsertTask(t),echauffement:!!t.warmup};
}
export function getRecords(rows:Row[],history:Session[]){return [...new Set(rows.filter(r=>!r.approche&&r.charge_kg>0).map(r=>r.exercice_id))].flatMap(id=>{const current=rows.filter(r=>r.exercice_id===id&&!r.approche&&!r.intercalaire&&!r.echauffement);const old=history.filter(s=>s.statut==='terminee').flatMap(s=>s.series).filter(r=>r.exercice_id===id&&!r.approche&&!r.intercalaire&&!r.echauffement);const max=Math.max(...current.map(r=>r.charge_kg)),prev=Math.max(0,...old.map(r=>r.charge_kg));return max>prev?[{id,old:prev,value:max}]:[]})}
export function finishRun(run:Run,history:Session[],status:Session['statut']='terminee'):Session{const now=run.finishedAt??Date.now();if(run.phase==='BILAN')status='terminee';return {estimation:learningMeasurement(run,status,now),seance_uuid:run.uuid,date:localDate(new Date(run.startedAt)),seance_id:run.model.id,seance_version:run.model.version,nom:run.model.nom,heure_debut:new Date(run.startedAt).toISOString(),heure_fin:new Date(now).toISOString(),duree_min:Math.round((now-run.startedAt)/6000)/10,exercices_prevus:new Set(run.tasks.filter(t=>t.kind==='set'&&!t.warmup&&!isInsertTask(t)).map(t=>t.ex.id)).size,exercices_faits:new Set(run.rows.filter(r=>!r.approche&&!r.intercalaire&&!r.echauffement).map(r=>r.exercice_id)).size,volume_kg:run.rows.filter(r=>!r.approche&&!r.intercalaire&&!r.echauffement).reduce((n,r)=>n+r.charge_kg*r.reps_faites,0),rpe_global:run.rpe,ressenti:run.note,records:getRecords(run.rows,history).map(x=>x.id),statut:status,series:run.rows,retours:Object.entries(run.retours).map(([id,retour])=>({uuid:uid(),seance_uuid:run.uuid,date:localDate(new Date(run.startedAt)),exercice_id:id,retour,saisi_en:'bilan_seance'}))}}

// Skip remaining sets/sides in this block, along with their rests and review.
export function skipExercise(run:Run,now=Date.now()):Run{
 const t=run.tasks[run.cursor];if(!t||!['ISOMETRIC','CHARGE','READY','COUNTDOWN','EXECUTION'].includes(run.phase))return run;
 const next=run.tasks.findIndex((x,i)=>i>run.cursor&&x.kind==='set'&&(x.entry.ordre!==t.entry.ordre||x.ex.id!==t.ex.id));
 return enter({...run,estimateExcluded:true,restCursor:undefined,restDeadline:undefined},next<0?run.tasks.length:next,now);
}
export function skipFiller(run:Run):Run{
 if(run.phase!=='REST')return run;
 return {...run,estimateExcluded:true,fillerIndex:run.tasks[run.cursor].fillers?.length??0,fillerDeadline:null,filler_reps:undefined,angle_deg:undefined};
}

// Move directly into the next set; only an unknown load still needs user input.
export function advanceWorkout(run:Run,now=Date.now(),automatic=false):Run {
 let cursor=run.cursor+1;
 while(run.tasks[cursor]?.kind==='review')cursor++;
 const next=enter(run,cursor,now);
 if(automatic&&(run.transitionSeconds??5)>0&&['COUNTDOWN','READY'].includes(next.phase))return {...next,phase:'COUNTDOWN',deadline:now+(run.transitionSeconds??5)*1000};
 return startExecution(next,now);
}
export function tickWorkout(run:Run,barKg:number,now=Date.now(),autoFillers=true):Run {
 if(run.pausedAt!==null||run.phase==='ISOMETRIC')return run;
 if(run.phase==='REST'){
  let next=run;
  // Only timed fillers can confirm themselves, at their own full deadline.
  // Recovery expiry must never validate repetitions or truncate an unfinished hold.
  while(autoFillers&&next.fillerDeadline!==null&&next.fillerDeadline<=now){
   const filler=next.tasks[next.cursor]?.fillers?.[next.fillerIndex];
   if(!filler||measureFor(filler.ex,filler.entry)!=='duration')break;
   next=completeFiller(next,barKg,true,next.fillerDeadline);
   if(next.phase!=='REST')return next;
  }
  if(next.tasks[next.cursor]?.fillers?.[next.fillerIndex])return next;
  if(run.deadline!==null&&now>=run.deadline){
   return advanceWorkout(next,now,true);
  }
  return next;
 }
 if(run.phase==='VALIDATION'&&run.restDeadline!==undefined&&now>=run.restDeadline){
  return tickWorkout(validateExecution(run,barKg,true,now),barKg,now,autoFillers);
 }
 if(run.deadline===null||now<run.deadline)return run;
 if(run.phase==='COUNTDOWN')return startExecution(run,now);
 if(run.phase==='EXECUTION'){
  if(!autoFillers&&isInsertTask(run.tasks[run.cursor]))return run;
  return completeExecution(run,now,barKg,true);
 }
 if(run.phase==='VALIDATION'&&run.auto)return validateExecution(run,barKg,true,now);
 if(run.phase==='REVIEW'&&run.auto)return advanceWorkout(run,now,true);
 return run;
}
export function restartWorkout(run:Run,now=Date.now()):Run {
 const active=run.pausedAt===null?run:togglePause(run,now);
 if(active.phase==='REST')return restartTimer(active,active.tasks[active.cursor].fillers?.[active.fillerIndex]?'activity':'rest',now);
 if(active.phase==='EXECUTION')return {...active,phaseAt:now,executionAt:now,deadline:active.tasks[active.cursor].seconds?now+active.tasks[active.cursor].seconds*1000:null};
 if(active.phase==='COUNTDOWN')return {...active,phaseAt:now,deadline:now+(active.transitionSeconds??5)*1000};
 if(active.phase==='VALIDATION'||active.phase==='REVIEW')return {...active,auto:true,phaseAt:now,deadline:now+AUTO_VALIDATE_SECONDS*1000};
 return active;
}

export function isometricSuggestions(tasks:Task[],sessionId:string,history:Session[]){
 const result:NonNullable<Run['isometricTargets']>={};
 for(const task of tasks.flatMap(t=>[t,...(t.fillers??[])])){
  if(!hasAngle(task.ex)||result[task.ex.id])continue;
  const prior=history.filter(s=>s.statut==='terminee'&&s.seance_id===sessionId&&s.series.some(r=>r.exercice_id===task.ex.id&&r.duree_s>0)).sort((a,b)=>b.heure_debut.localeCompare(a.heure_debut))[0];
  const row=prior?.series.find(r=>r.exercice_id===task.ex.id&&!!r.intercalaire===!!task.entry.intercalaire_de.length&&r.duree_s>0);
  const feedback=prior?.retours.find(r=>r.exercice_id===task.ex.id)?.retour;
  const suggested=row?Math.max(10,row.duree_s+(feedback==='facile'?10:feedback==='trop_dur'?-10:0)):task.seconds;
  result[task.ex.id]={seconds:task.kind==='rest'||task.entry.intercalaire_de.length?Math.min(task.seconds,suggested):suggested,angle:row?.angle_deg??task.entry.angle_deg};
 }
 return result;
}
function prepareIsometric(run:Run):Run{
 const task=run.tasks[run.cursor],filler=task?.kind==='rest'?task.fillers?.[run.fillerIndex]:undefined,active=filler??task;
 if(!active||task.kind==='review'||!['REST','COUNTDOWN'].includes(run.phase)||!hasAngle(active.ex))return run;
 if(run.confirmedIsometrics?.includes(active.ex.id))return {...run,angle_deg:run.isometricTargets?.[active.ex.id]?.angle??active.entry.angle_deg};
 const target=run.isometricTargets?.[active.ex.id]??{seconds:active.seconds,angle:active.entry.angle_deg};
 return {...run,phase:'ISOMETRIC',setupPhase:task.kind==='rest'?'REST':'COUNTDOWN',angle_deg:target.angle,isometricTargets:{...run.isometricTargets,[active.ex.id]:target}};
}
export function confirmIsometric(run:Run,seconds:number,angle:number|undefined,now=Date.now()):Run{
 if(run.phase!=='ISOMETRIC'||run.pausedAt!==null)return run;
 const task=run.tasks[run.cursor],active=task.kind==='rest'?task.fillers![run.fillerIndex]:task;
 const value={seconds:Math.max(1,Math.round(seconds)),angle};
 const change=(t:Task,filler=false):Task=>t.ex.id===active.ex.id&&t.kind==='set'?{...t,seconds:filler?Math.min(t.seconds,Math.max(1,Math.round(t.seconds*value.seconds/active.seconds))):active.entry.intercalaire_de.length?t.seconds:value.seconds,entry:{...t.entry,angle_deg:angle}}:t;
 const tasks=run.tasks.map(t=>({...change(t,isInsertTask(t)),fillers:t.fillers?.map(f=>change(f,true))}));
 const phase=run.setupPhase??'COUNTDOWN',delta=now-(task.kind==='rest'?run.fillerAt:run.phaseAt);
 const next:Run={...run,tasks,phase,setupPhase:undefined,phaseAt:now,angle_deg:angle,isometricTargets:{...run.isometricTargets,[active.ex.id]:value},confirmedIsometrics:[...(run.confirmedIsometrics??[]),active.ex.id],deadline:phase==='REST'&&run.deadline!==null?run.deadline+delta:now+(run.transitionSeconds??5)*1000,restDeadline:run.restDeadline===undefined?undefined:run.restDeadline+delta,fillerAt:now,fillerDeadline:phase==='REST'?now+tasks[run.cursor].fillers![run.fillerIndex].seconds*1000:null};
 return phase==='COUNTDOWN'&&(run.transitionSeconds??5)===0?startExecution(next,now):next;
}
