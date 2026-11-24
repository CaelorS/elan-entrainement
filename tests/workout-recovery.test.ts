import test from 'node:test';
import assert from 'node:assert/strict';
import {compile,makeRun,enter,confirmIsometric,tickWorkout,completeFiller,isometricSuggestions,finishRun} from '../lib/engine.ts';
import {remainingWorkoutSeconds} from '../lib/workout-estimate.ts';
import {explicitPauses} from '../lib/pause-slots.ts';
import {restBudget} from '../lib/library.ts';
import type {Exercise,Entry,Model,Run,Session,Task} from '../lib/types';
const ex={id:'squat_isometrique',nom:'Chaise',categorie:'isometrie',unilateral:false,type_charge:'poids_corps'} as Exercise;
const main={exercice_id:ex.id,ordre:1,series:4,mesure:'duration',duree_s:120,repos_s:120,approche:false,intercalaire_de:[],angle_deg:110,reps_min:0,reps_max:0,format:'',note:''} as Entry;
const model={id:'morning',nom:'Matin',pauses_explicites:true,exercices:[main]} as Model;
const program={catalogue:[ex],modeles:[model]};
test('every exercise has only between-set recovery, including unilateral and one-set blocks',()=>{
 const m={...model,exercices:[main,{...main,ordre:2,series:1},{...main,ordre:3,series:2}]};
 const tasks=compile(m,program,false,-1);assert.deepEqual(tasks.filter(t=>t.kind==='rest').map(t=>[t.entry.ordre,t.index]),[[1,1],[1,2],[1,3],[3,1]]);
 const uni=compile(m,{...program,catalogue:[{...ex,unilateral:true}]},false,-1);assert.deepEqual(uni.filter(t=>t.kind==='rest').map(t=>[t.entry.ordre,t.index]),[[1,1],[1,2],[1,3],[3,1]]);
});
test('isometric setup asks once, carries angle/duration to all sets, and records the actual hold',()=>{
 let r=makeRun(model,program,[],false,0);assert.equal(r.phase,'ISOMETRIC');
 const start=r.phaseAt+1000;r=confirmIsometric(r,130,105,start);assert.equal(r.phase,'EXECUTION');assert.equal(r.deadline,start+130000);
 r=tickWorkout(r,8,start+130000);assert.equal(r.rows[0].duree_s,130);assert.equal(r.rows[0].angle_deg,105);
 const next=r.tasks.findIndex(t=>t.kind==='set'&&t.index===2);r=enter(r,next,start+250000);assert.equal(r.phase,'EXECUTION');assert.equal(r.angle_deg,105);assert.equal(r.tasks[next].seconds,130);
});
test('easy isometric feedback suggests ten seconds, never an unsolicited angle change',()=>{
 const tasks=compile(model,program,false,-1);
 const history=[{statut:'terminee',seance_id:model.id,heure_debut:'2026-11-23',series:[{exercice_id:ex.id,duree_s:120,angle_deg:110}],retours:[{exercice_id:ex.id,retour:'facile'}]}] as Session[];
 assert.deepEqual(isometricSuggestions(tasks,model.id,history)[ex.id],{seconds:130,angle:110});
 history[0].statut='abandonnee';assert.equal(isometricSuggestions(tasks,model.id,history)[ex.id].seconds,120);
});
test('removed final pause preserves all inserts and combined budgets count all sides',()=>{
 const filler={...main,ordre:2,series:1,duree_s:70,intercalaire_de:[1],pause:{approche:false,index:4}};
 const m=explicitPauses({...model,exercices:[main,filler,{...filler,ordre:3,pause:{approche:false,index:1}}]},[ex]);
 assert.ok(m.exercices.filter(e=>e.pause).every(e=>e.pause!.index<4));
 assert.equal(compile(m,program,false,-1).flatMap(t=>t.fillers??[]).length,2);
 const grouped={...m,exercices:m.exercices.map(e=>e.intercalaire_de.length?{...e,pause:{approche:false,index:1}}:e)};
 assert.equal(restBudget(grouped,[ex]).reports[0].missing,20);
});
test('automatic fillers record both sides, then preserve free recovery; no infinite setup loop',()=>{
 const foot={...ex,id:'foot',unilateral:true};
 const m={...model,exercices:[main,{...main,exercice_id:'foot',ordre:2,series:1,duree_s:20,intercalaire_de:[1],pause:{approche:false,index:1}},{...main,ordre:3,series:1,duree_s:30,intercalaire_de:[1],pause:{approche:false,index:1}}]};
 const p={catalogue:[ex,foot],modeles:[m]};let r=makeRun(m,p,[],false,0);
 // Skip the main setup to exercise the first encounter during a grouped pause.
 r=enter({...r,confirmedIsometrics:[]},r.tasks.findIndex(t=>t.kind==='rest'),1000);
 r=tickWorkout(r,8,41000);assert.equal(r.rows.length,2);assert.equal(r.phase,'ISOMETRIC');assert.deepEqual(r.rows.map(row=>row.cote),['gauche','droite']);
 r=confirmIsometric(r,30,100,42000);r=tickWorkout(r,8,72000);assert.equal(r.rows.length,3);assert.equal(r.phase,'REST');assert.equal(r.fillerIndex,3);assert.equal(r.rows[2].valide_auto,true);
 assert.ok(remainingWorkoutSeconds(r,72000)>0);
});
test('remaining time uses the longest simultaneous rest/filler clock, respects pause and finishes at zero',()=>{
 const task={id:'rest',index:1,side:'bilateral',approach:false,factor:1,reps:0,kind:'rest',seconds:120,fillers:[],entry:main,ex} as Task;
 const r={tasks:[task],cursor:0,phase:'REST',deadline:121000,pausedAt:null,fillerIndex:0} as Run;
 assert.equal(remainingWorkoutSeconds(r,61000),60);
 assert.equal(remainingWorkoutSeconds({...r,pausedAt:61000},101000),60);
 assert.equal(remainingWorkoutSeconds({...r,phase:'BILAN'},61000),0);
});
