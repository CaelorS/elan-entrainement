import test from 'node:test';
import assert from 'node:assert/strict';
import {compile,makeRun,enter,tickWorkout,finishRun,completeExecution} from '../lib/engine.ts';
import {estimateSession} from '../lib/session-estimate.ts';
import {remainingWorkoutSeconds} from '../lib/workout-estimate.ts';
import type {Entry,Exercise,Model,Program} from '../lib/types.ts';

const strength={id:'press',nom:'Développé',categorie:'force',type_charge:'poids_corps',unilateral:false} as Exercise;
const foot={...strength,id:'foot',categorie:'mobilite',unilateral:true};
const base:Entry={ordre:1,exercice_id:'press',series:4,reps_min:8,reps_max:8,mesure:'reps',duree_s:0,repos_s:90,approche:false,intercalaire_de:[],format:'',note:''};
function insert(ordre:number,parent:number,index:number,seconds:number):Entry{
 return {...base,ordre,exercice_id:'foot',series:1,mesure:'duration',duree_s:seconds,repos_s:0,intercalaire_de:[parent],pause:{approche:false,index}};
}
function setup(exercices:Entry[]){
 const model={id:'day',nom:'Séance',version:2,pauses_explicites:true,exercices} as Model;
 const program:Program={modeles:[model],catalogue:[strength,foot]};
 return {model,program};
}
test('deload changes only strength work, preserving approaches, sides, warmups and optional final rest',()=>{
 const {model,program}=setup([
  {...base,echauffement:true,series:2},
  {...base,ordre:2,series:5,approche:true,approches:[{charge_pct:60,repetitions:5,repos_s:40}],repos_apres_derniere_serie:true},
  {...base,ordre:3,series:1},
  {...base,ordre:4,exercice_id:'foot',series:3}
 ]);
 program.catalogue[0]={...strength,unilateral:true};
 const original=structuredClone(program);
 const run=makeRun(model,program,[], 'deload');
 const sets=run.tasks.filter(t=>t.kind==='set'&&!t.approach);
 assert.deepEqual([1,2,3,4].map(n=>sets.filter(t=>t.entry.ordre===n).length),[4,6,2,6]);
 assert.deepEqual(run.tasks.filter(t=>t.approach&&t.kind==='set').map(t=>t.reps),[5,5]);
 assert.deepEqual(run.tasks.filter(t=>t.kind==='rest'&&t.entry.ordre===2).map(t=>t.seconds),[40,90,90,90]);
 assert.equal(run.reduced,false);
 assert.deepEqual(program,original);
 assert.equal(makeRun(model,program,[],false).tasks.filter(t=>t.kind==='set'&&t.entry.ordre===2&&!t.approach).length,10);
});
test('inserts move only forward, respect occupied time and stay together on both sides',()=>{
 const {model,program}=setup([base,insert(2,1,2,20),insert(3,1,3,35),
  {...base,ordre:4,series:3,repos_s:60},insert(5,4,1,10)]);
 const preview=estimateSession(model,program,[],'deload');
 const run=makeRun(model,program,[],'deload');
 assert.equal(run.estimateBaseSeconds,preview.base);
 assert.equal(remainingWorkoutSeconds(run,run.startedAt),preview.seconds);
 const pauses=run.tasks.filter(t=>t.kind==='rest');
 assert.deepEqual(pauses.map(t=>t.fillers?.map(f=>f.entry.ordre)),[[],[5,5,2,2]]);
 assert.deepEqual(run.tasks.slice(-2).map(t=>[t.kind,t.entry.ordre,t.side]),[['set',3,'gauche'],['set',3,'droite']]);
 assert.equal(compile(model,program,false).filter(t=>t.kind==='rest').length,5);
});
test('without rests, end inserts run through to the summary and keep their identity in history',()=>{
 const {model,program}=setup([{...base,series:2,mesure:'duration',duree_s:15},insert(2,1,1,20)]);
 let run=makeRun(model,program,[],'deload',0);
 const start=run.startedAt;
 assert.equal(run.tasks.length,3);
 run=tickWorkout(run,20,start+15000);
 assert.equal(run.phase,'EXECUTION');
 assert.equal(tickWorkout(run,20,start+35000,false).cursor,1);
 run=tickWorkout(run,20,start+35000);
 run=tickWorkout(run,20,start+55000);
 assert.equal(run.phase,'BILAN');
 const result=finishRun(run,[]);
 assert.deepEqual(result.series.map(r=>[r.intercalaire,r.duree_s]),[[false,15],[true,20],[true,20]]);
 assert.equal(result.exercices_prevus,1);
 assert.equal(result.exercices_faits,1);
 assert.equal(result.estimation?.eligible,true);
 assert.equal(result.estimation?.base_s,55);
});
test('a strength insert moved to the end needs no load confirmation and records the actual reps',()=>{
 const {model,program}=setup([{...base,series:2},{...insert(2,1,1,0),exercice_id:'press',mesure:'reps'}]);
 program.catalogue[0]={...strength,type_charge:'barre'};
 let run=makeRun(model,program,[],'deload',0);
 run=enter(run,run.tasks.length-1,1000);
 assert.equal(run.phase,'EXECUTION');
 run=completeExecution({...run,reps:6},20000);
 assert.equal(run.rows[0].reps_faites,6);
 assert.equal(run.rows[0].intercalaire,true);
 assert.equal(run.rows[0].charge_applicable,false);
});
