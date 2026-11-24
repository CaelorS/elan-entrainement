import test from 'node:test';import assert from 'node:assert/strict';
import {explicitPauses,pauseSlots,placeInPause} from '../lib/pause-slots.ts';import {compile} from '../lib/engine.ts';import {restBudget,fitRest} from '../lib/library.ts';import type {Model,Exercise,Entry} from '../lib/types';
const cat=[{id:'squat',categorie:'force',unilateral:false},{id:'foot',categorie:'mobilite',unilateral:false}] as Exercise[];
const main={exercice_id:'squat',ordre:1,series:4,reps_min:5,reps_max:5,duree_s:0,repos_s:180,approche:true,intercalaire_de:[],format:"",note:""} as Entry;
const insert={exercice_id:'foot',ordre:2,series:2,duree_s:100,repos_s:0,approche:false,intercalaire_de:[1]} as Entry;
const model={exercices:[main,insert]} as Model;
test('four work sets expose three pauses plus three separate approaches',()=>{const slots=pauseSlots(model,cat);assert.equal(slots.filter(s=>!s.approche).length,3);assert.equal(slots.filter(s=>s.approche).length,3);assert.equal(slots.reduce((n,s)=>n+s.seconds,0),810)});
test('legacy repeats become distinct occurrences without modifying source',()=>{const m=explicitPauses(model,cat);const inserts=m.exercices.filter(e=>e.intercalaire_de.length);assert.equal(inserts.length,2);assert.ok(inserts.every(e=>e.series===1));assert.deepEqual(inserts.map(e=>e.pause),[{approche:false,index:1},{approche:false,index:2}]);assert.equal(model.exercices[1].series,2);assert.equal(explicitPauses(m,cat),m)});
test('drop assigns exact execution pause and occupied slots keep both activities',()=>{const m=explicitPauses(model,cat),source=m.exercices[1].ordre;const moved=placeInPause(m,source,1,{approche:false,index:3});const tasks=compile(moved,{modeles:[moved],catalogue:cat},false,-1);assert.equal(tasks.find(t=>t.kind==='rest'&&!t.approach&&t.index===3)?.fillers?.[0].ex.id,'foot');assert.equal(tasks.find(t=>t.kind==='rest'&&!t.approach&&t.index===1)?.fillers?.length,0);assert.equal(compile(placeInPause(m,source,1,{approche:false,index:2}),{modeles:[m],catalogue:cat}).find(t=>t.kind==='rest'&&!t.approach&&t.index===2)?.fillers?.length,2)});
test('slot checks its own duration even with plenty of rest elsewhere',()=>{const m=placeInPause(explicitPauses(model,cat),2,1,{approche:true,index:1});assert.equal(restBudget(m,cat).reports[0].missing,10);const fixed=fitRest(m,cat);assert.equal(restBudget(fixed,cat).reports[0].missing,0)});

test('editing sets inside an explicit pause preserves the requested count',()=>{const m=explicitPauses(model,cat);m.exercices[1].series=2;const next=explicitPauses(m,cat);assert.equal(next.exercices[1].series,2);assert.equal(next.exercices.length,m.exercices.length);const tasks=compile(next,{modeles:[next],catalogue:cat},false,-1);assert.equal(tasks.find(t=>t.kind==='rest'&&!t.approach&&t.index===1)?.fillers?.length,2)});

test('repetition inserts have no implicit time constraint, including unilateral sets',()=>{const catalogue=[cat[0],{...cat[1],unilateral:true}];const m=explicitPauses({...model,exercices:[main,{...insert,series:1,duree_s:0,reps_min:10,reps_max:10,mesure:'reps'}]},catalogue);m.exercices[1].series=2;assert.equal(restBudget(m,catalogue).reports[0].missing,0);assert.equal(restBudget(m,catalogue).reports[0].required,0);assert.equal(fitRest(m,catalogue).exercices[0].repos_s,180)});

test('approach recovery defaults to half work recovery and an explicit value, including zero, wins',()=>{
 for(const [work,custom,expected] of [[200,undefined,100],[240,undefined,120],[200,45,45],[200,0,0]] as const){
  const m={...model,exercices:[{...main,repos_s:work,approche_repos_s:custom}]};
  assert.ok(pauseSlots(m,cat).filter(s=>s.approche).every(s=>s.seconds===expected));
 }
});
test('short-pause reports identify the actual slot and fix only that type of recovery',()=>{
 const m=placeInPause(explicitPauses(model,cat),2,1,{approche:true,index:1});
 const report=restBudget(m,cat).reports[0];
 assert.ok(report.available>report.required);
 assert.deepEqual(report.conflicts,[{exerciseId:'foot',approach:true,index:1,available:90,required:100,missing:10,unplaced:false}]);
 const fixed=fitRest(m,cat);assert.equal(fixed.exercices[0].repos_s,180);assert.equal(fixed.exercices[0].approche_repos_s,100);
 const work={...m,exercices:m.exercices.map(e=>e.ordre===2?{...e,duree_s:200,pause:{approche:false,index:1}}:e)};
 const workFixed=fitRest(work,cat);assert.equal(workFixed.exercices[0].repos_s,200);assert.equal(workFixed.exercices[0].approche_repos_s,90);
 assert.equal(restBudget(workFixed,cat).reports[0].missing,0);
});
