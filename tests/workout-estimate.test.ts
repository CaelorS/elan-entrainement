import test from 'node:test';
import assert from 'node:assert/strict';
import {compile,makeRun,startExecution,confirmLoad,tickWorkout,togglePause,finishRun,enter,skipExercise} from '../lib/engine.ts';
import {taskEstimate,remainingWorkoutSeconds,executionCoefficient,activeWorkoutSeconds,boundExecutionCoefficient} from '../lib/workout-estimate.ts';
import {estimateSession} from '../lib/session-estimate.ts';
import {estimatedSeconds} from '../lib/activity.ts';
import {explicitPauses,pauseSlots} from '../lib/pause-slots.ts';
import {changeWorkoutExercise} from '../lib/workout-order.ts';
import type {Exercise,Entry,Model,Program,Session,Task} from '../lib/types.ts';
const ex={id:'press',nom:'Développé',categorie:'force',type_charge:'halteres',unilateral:false} as Exercise;
const e={exercice_id:'press',ordre:1,mesure:'reps',series:2,reps_min:10,reps_max:10,duree_s:0,repos_s:60,approche:false,intercalaire_de:[],note:'',format:''} as Entry;
const m={id:'session',nom:'Séance',sous_titre:'',duree_min:0,actif_du:'',actif_au:'',archive:false,version:1,jours:[],exercices:[e],pauses_explicites:true} as Model;
const p:Program={catalogue:[ex],modeles:[m]};
function sample(i:number,ratio:number):Session{return {seance_uuid:String(i),date:'2026-11-30',seance_id:'session',seance_version:1,nom:'Séance',duree_min:1,exercices_prevus:1,exercices_faits:1,volume_kg:0,rpe_global:null,ressenti:'',records:[],series:[],retours:[],heure_debut:new Date(1700000000000+i*1000).toISOString(),heure_fin:new Date(1700000000000+i*1000).toISOString(),statut:'terminee',estimation:{version:1,base_s:100,actif_s:ratio*100,pauses_s:0,eligible:true,coefficient:4}} as Session}
test('all formats use the approved effort constants, sets and sides',()=>{
 const t=compile(m,p,false,-1)[0];assert.equal(estimatedSeconds(t),50);assert.equal(estimatedSeconds({...t,reps:1}),10);
 assert.equal(estimatedSeconds({...t,entry:{...e,mesure:'distance',distance_m:5}}),50);
 assert.equal(estimatedSeconds({...t,entry:{...e,mesure:'distance',distance_m:1}}),20);
 assert.equal(estimatedSeconds({...t,entry:{...e,mesure:'execution'}}),30);
 assert.equal(estimatedSeconds({...t,seconds:43,entry:{...e,mesure:'duration'}}),43);
 const uni=compile({...m,exercices:[{...e,approche:true,approches:[{charge_pct:40,repetitions:4,repos_s:15}]}]},{...p,catalogue:[{...ex,unilateral:true}]},false,-1);
 assert.equal(uni.filter(t=>t.kind==='set').reduce((n,t)=>n+estimatedSeconds(t),0),240);
});
test('home/editor/start estimates agree, and edits recalculate immediately',()=>{
 const r=makeRun(m,p,[],false,5),a=estimateSession(m,p,[],false,5);
 assert.equal(a.base,r.estimateBaseSeconds);assert.equal(a.seconds,remainingWorkoutSeconds(r,r.startedAt));
 const edited={...m,exercices:[{...e,reps_min:12,reps_max:12}]};
 assert.equal(estimateSession(edited,p).seconds-a.seconds,20);
 assert.ok(estimateSession(m,p,[],true).seconds<a.seconds);
 assert.equal(estimateSession({...m,exercices:[{...e,jours:[(new Date().getDay()+1)%7]}]},p).seconds,0);
});
test('rest overlaps fillers and validation instead of counting them twice',()=>{
 const filler={...ex,id:'mobility',categorie:'mobilite',type_charge:'aucune'};
 const model={...m,exercices:[e,{...e,exercice_id:'mobility',ordre:2,series:1,mesure:'duration' as const,duree_s:40,intercalaire_de:[1],pause:{approche:false,index:1}}]};
 const program={...p,catalogue:[ex,filler]};
 assert.equal(estimateSession(model,program).base,178); // 2×50 effort + 2×5 prep + 60 rest + final validation 8.
 const longer={...model,exercices:[e,{...model.exercices[1],duree_s:80}]};
 assert.equal(estimateSession(longer,program).base,206); // 8 validation + 80 filler > 60 rest.
 let r=makeRun(longer,program,[],false,5),now=r.startedAt;
 for(let steps=0;steps<30&&r.phase!=='BILAN';steps++){
  if(r.phase==='CHARGE'){r=confirmLoad(r,now);continue}
  if(r.phase==='READY'){r=startExecution(r,now);continue}
  if(r.phase==='EXECUTION'&&r.deadline===null)now+=estimatedSeconds(r.tasks[r.cursor])*1000;
  else now=Math.max(now,r.phase==='REST'?Math.max(r.deadline??now,r.fillerDeadline??now):r.deadline??now);
  if(r.phase==='EXECUTION'&&r.deadline===null){r={...r,deadline:now}}
  r=tickWorkout(r,8,now,true);
 }
 assert.equal(r.phase,'BILAN');assert.equal((r.finishedAt!-r.startedAt)/1000,r.estimateBaseSeconds);
 assert.equal(finishRun(r,[]).estimation?.eligible,true);
});
test('coefficient uses only twenty eligible snapshots, uncorrected denominators, stable identity and timer floor',()=>{
 const history=[sample(-1,.5),sample(0,20),...Array.from({length:20},(_,i)=>sample(i+1,1.5)),{...sample(25,6),statut:'abandonnee' as const},{...sample(26,6),estimation:undefined},{...sample(27,6),estimation:{...sample(27,6).estimation!,eligible:false}}];
 assert.deepEqual(executionCoefficient(history),{value:1.5,samples:20});
 assert.deepEqual(executionCoefficient([sample(1,2),sample(1,2)]),{value:1.5,samples:1});
 assert.equal(executionCoefficient([]).value,1);
 const timed={...m,exercices:[{...e,mesure:'duration' as const,duree_s:60,series:1}]};
 const run=makeRun(timed,p,[sample(1,.1)],false,5);
 assert.equal(remainingWorkoutSeconds(run,run.startedAt),73); // prep + duration + automatic validation
 assert.equal(run.executionCoefficient,1);assert.equal(remainingWorkoutSeconds({...run,phase:'BILAN'}),0);
});
test('manual pauses are excluded from learning, snapshots survive later edits, skipped sets are ineligible',()=>{
 const model={...m,exercices:[{...e,series:1,mesure:'duration' as const,duree_s:30}]};
 const program={...p,catalogue:[{...ex,categorie:'mobilite',type_charge:'aucune'}]};
 let run=makeRun(model,program,[],false,0),at=run.startedAt;
 run=togglePause(run,at+10000);assert.equal(activeWorkoutSeconds(run,at+100000),10);
 run=togglePause(run,at+70000);run=tickWorkout(run,8,at+90000);
 assert.equal(run.phase,'BILAN');const session=finishRun(run,[]);
 assert.deepEqual(session.estimation,{version:1,base_s:30,actif_s:30,pauses_s:60,coefficient:1,eligible:true});
 model.exercices[0].duree_s=900;assert.equal(session.estimation!.base_s,30);
 const skipped=skipExercise(makeRun(m,p,[],false));assert.equal(finishRun(skipped,[]).estimation?.eligible,false);
});
test('rest remainder freezes while paused, uses filler overflow and actual task adjustments',()=>{
 let run=makeRun(m,p,[],false),at=run.startedAt;
 run=enter(run,run.tasks.findIndex(t=>t.kind==='rest'),at);
 const before=remainingWorkoutSeconds(run,at+10000);
 assert.equal(remainingWorkoutSeconds({...run,pausedAt:at+10000},at+100000),before);
 const changed={...run,tasks:run.tasks.map(t=>t.kind==='set'?{...t,reps:20}:t)};
 assert.equal(remainingWorkoutSeconds(changed,at+10000)-before,50);
});
test('optional last-set recovery defaults off, inherits session, supports explicit false and single/unilateral sets',()=>{
 assert.equal(pauseSlots(m,p.catalogue).length,1);
 const model={...m,repos_apres_derniere_serie:true,exercices:[{...e,series:1},{...e,ordre:2,series:1,repos_apres_derniere_serie:false},{...e,ordre:3,series:1,repos_apres_derniere_serie:true}]};
 const tasks=compile(model,{...p,catalogue:[{...ex,unilateral:true}]},false,-1);
 assert.deepEqual(tasks.filter(t=>t.kind==='rest').map(t=>[t.entry.ordre,t.side]),[[1,'droite'],[3,'droite']]);
 assert.equal(compile({...model,repos_apres_derniere_serie:false},p,false,-1).filter(t=>t.kind==='rest').length,1);
 assert.equal(pauseSlots({...m,repos_apres_derniere_serie:true,exercices:[{...e,repos_s:0}]},p.catalogue).length,0);
});
test('final pause keeps inserts, survives reorder, and ends only after the recovery',()=>{
 const main={...e,series:1,repos_apres_derniere_serie:true};
 const filler={...main,ordre:3,intercalaire_de:[1],pause:{approche:false,index:1},mesure:'duration' as const,duree_s:20};
 const model={...m,exercices:[main,{...e,ordre:2,series:1},filler]};
 const explicit=explicitPauses(model,p.catalogue);assert.equal(explicit.exercices[2].pause?.index,1);
 let run=makeRun(explicit,p,[],false,0);assert.equal(run.tasks.find(t=>t.kind==='rest')?.fillers?.length,1);
 run=changeWorkoutExercise(run,2,8);assert.equal(run.tasks.at(-1)?.kind,'rest');
 const end=enter(run,run.tasks.length-1,1000);assert.equal(end.phase,'REST');assert.equal(tickWorkout(end,8,61000).phase,'BILAN');
});

test('coefficient bounds apply to the raw rolling mean, with strict anomaly thresholds',()=>{
 for(const [raw,expected] of [[.29,1],[.3,.5],[.49,.5],[.5,.5],[1.2,1.2],[1.6,1.5],[2,1.5],[2.01,1],[NaN,1],[Infinity,1]])assert.equal(boundExecutionCoefficient(raw),expected);
 assert.equal(executionCoefficient([sample(1,.2),sample(2,1)]).value,.6);
 assert.equal(executionCoefficient([sample(1,4),sample(2,1)]).value,1);
});
test('individual sessions above twice the frozen estimate do not bias or occupy the rolling window',()=>{
 const valid=Array.from({length:20},(_,i)=>sample(i,1.25));
 const forgotten=sample(21,12);
 const history=[...valid,forgotten,sample(22,2.001)];
 assert.deepEqual(executionCoefficient(history),{value:1.25,samples:20});
 assert.deepEqual(executionCoefficient([forgotten]),{value:1,samples:0});
 assert.deepEqual(executionCoefficient([sample(1,2)]),{value:1.5,samples:1});
 assert.equal(history.length,22); // Exclusion does not delete training history.
 const partial={...sample(23,1),statut:'abandonnee' as const,estimation:{version:1 as const,source:'historique_reconstitue' as const,reconstruction_version:1 as const,base_s:100,ecoule_s:201,actif_s:null,pauses_s:null,coefficient:null,eligible:true,partielle:true,transition_s:5}};
 assert.deepEqual(executionCoefficient([...valid,partial]),{value:1.25,samples:20});
 assert.deepEqual(executionCoefficient([{...partial,estimation:{...partial.estimation,ecoule_s:200}}]),{value:1.5,samples:1});
});
test('new history updates every session estimate and the next launch, ignoring forgotten timers',()=>{
 const other={...m,id:'other',exercices:[{...e,reps_min:20,reps_max:20}]};
 const program={...p,modeles:[m,other]};
 const history=[sample(1,1.5),sample(2,20)];
 for(const model of program.modeles){
  const before=estimateSession(model,program,[]),after=estimateSession(model,program,history);
  assert.equal(after.coefficient,1.5);
  assert.equal(after.seconds,Math.ceil(before.base*1.5));
  const run=makeRun(model,program,history,false,5);
  assert.equal(run.executionCoefficient,after.coefficient);
  assert.equal(remainingWorkoutSeconds(run,run.startedAt),after.seconds);
 }
});
test('historical reconstruction is explicit, preserves unknown pauses and rolls out with measured sessions',()=>{
 const historical={...sample(0,1),statut:'abandonnee' as const,estimation:{version:1 as const,source:'historique_reconstitue' as const,reconstruction_version:1 as const,base_s:100,ecoule_s:140,actif_s:null,pauses_s:null,coefficient:null,eligible:true,partielle:true,transition_s:5}};
 assert.deepEqual(executionCoefficient([historical]),{value:1.4,samples:1});
 assert.equal(executionCoefficient([historical,...Array.from({length:20},(_,i)=>sample(i+1,.8))]).samples,20);
 assert.ok(Math.abs(executionCoefficient([historical,...Array.from({length:20},(_,i)=>sample(i+1,.8))]).value-.8)<1e-10);
 assert.equal(executionCoefficient([{...historical,duree_inconnue:true}]).samples,0);
 assert.equal(executionCoefficient([{...historical,estimation:{...historical.estimation,ecoule_s:NaN}}]).samples,0);
});
