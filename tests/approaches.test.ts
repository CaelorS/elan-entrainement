import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {compile,makeRun,taskLoad} from '../lib/engine.ts';
import {approachError,approachSets} from '../lib/approaches.ts';
import {changeExerciseFormat} from '../lib/exercise-format.ts';
import {programSchema} from '../lib/backup.ts';
import {explicitPauses,pauseSlots} from '../lib/pause-slots.ts';
import {fitRest,restBudget} from '../lib/library.ts';
import type {Program,Entry} from '../lib/types.ts';
const demo=JSON.parse(readFileSync(new URL('../public/data/programme.json',import.meta.url),'utf8')) as Program;
const ex=demo.catalogue.find(e=>e.id==='squat')!;
const entry:Entry={...demo.modeles[0].exercices[0],exercice_id:'squat',mesure:'reps',series:2,reps_min:5,reps_max:5,repos_s:120,approche:true,intercalaire_de:[],ordre:1,approches:[{charge_pct:40,repetitions:8,repos_s:30},{charge_pct:65,repetitions:5,repos_s:0},{charge_pct:85,repetitions:2,repos_s:60},{charge_pct:100,repetitions:1,repos_s:90}]};
const model={...demo.modeles[0],pauses_explicites:true,exercices:[entry]};
test('custom approaches compile their count, order, reps, percentage and individual rests',()=>{
 const tasks=compile(model,demo,false,-1),sets=tasks.filter(t=>t.kind==='set'&&t.approach);
 assert.deepEqual(sets.map(t=>[t.index,t.factor,t.reps,t.approachCount]),[[1,.4,8,4],[2,.65,5,4],[3,.85,2,4],[4,1,1,4]]);
 assert.deepEqual(tasks.filter(t=>t.kind==='rest').map(t=>[t.approach,t.index,t.seconds]),[[true,1,30],[true,3,60],[true,4,90],[false,1,120]]);
 const run=makeRun(model,demo,[],false,-1);run.loads.squat=100;
 assert.deepEqual(sets.map(t=>taskLoad(run,t,8)),[40,66,86,100]);run.loads.squat=80;
 assert.deepEqual(sets.map(t=>taskLoad(run,t,8)),[32,52,68,80]);
 assert.equal(compile({...model,exercices:[{...entry,approche:false}]},demo,false,-1).filter(t=>t.approach).length,0);
});
test('unilateral approaches execute both sides and rest only after both; other equipment does not inherit bar minimum',()=>{
 const single={...ex,unilateral:true,type_charge:'halteres'},program={...demo,catalogue:[single]};
 const tasks=compile(model,program,false,-1);assert.deepEqual(tasks.filter(t=>t.kind==='set'&&t.approach&&t.index===1).map(t=>t.side),['gauche','droite']);
 assert.equal(tasks.filter(t=>t.kind==='rest'&&t.approach&&t.index===1).length,1);
 const run=makeRun(model,program,[],false,-1);run.loads.squat=10;assert.equal(taskLoad(run,tasks[0],20),4);
});
test('prescriptions survive backups, disable/enable and format changes clear incompatible approaches',()=>{
 const p=programSchema.parse({...demo,modeles:[model],catalogue:demo.catalogue.map(e=>e.id===ex.id?{...e,parametres_defaut:entry}:e)}) as Program;
 assert.deepEqual(p.modeles[0].exercices[0].approches,entry.approches);
 assert.deepEqual(p.catalogue.find(e=>e.id===ex.id)!.parametres_defaut!.approches,entry.approches);
 assert.equal(changeExerciseFormat(ex,entry,'duration').approches,undefined);
 for(const broken of [{...entry,approches:[]},{...entry,approches:[{charge_pct:NaN,repetitions:3,repos_s:0}]},{...entry,approches:[{charge_pct:50,repetitions:0,repos_s:0}]}])assert.ok(approachError(broken));
 assert.deepEqual(approachSets({...entry,approche:false}),[]);
});
test('custom pause four accepts inserts and fitRest adjusts only the overloaded approach',()=>{
 const insert={...entry,exercice_id:'knee_to_wall',ordre:2,series:1,mesure:'duration' as const,duree_s:100,cote:'bilateral' as const,approche:false,approches:undefined,reps_min:0,reps_max:0,repos_s:0,intercalaire_de:[1],pause:{approche:true,index:4}};
 const m={...model,exercices:[entry,insert]};assert.equal(restBudget(m,demo.catalogue).reports[0].missing,10);
 const fitted=fitRest(m,demo.catalogue);assert.deepEqual(fitted.exercices[0].approches!.map(a=>a.repos_s),[30,0,60,100]);assert.equal(fitted.exercices[0].repos_s,120);
 assert.equal(compile(fitted,demo,false,-1).find(t=>t.approach&&t.kind==='rest'&&t.index===4)?.fillers?.length,1);
 const shortened=explicitPauses({...m,exercices:[{...entry,approches:entry.approches!.slice(0,1)},insert]},demo.catalogue);
 assert.equal(shortened.exercices.length,2);const kept=shortened.exercices[1];assert.ok(pauseSlots(shortened,demo.catalogue).some(s=>s.parent===kept.intercalaire_de[0]&&s.approche===kept.pause!.approche&&s.index===kept.pause!.index));
});
