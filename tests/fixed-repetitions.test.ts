import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {normalizeProgram} from '../lib/legacy-formats.ts';
import {compile} from '../lib/engine.ts';
import type {Program} from '../lib/types.ts';
const demo=JSON.parse(readFileSync(new URL('../public/data/programme.json',import.meta.url),'utf8')) as Program;
test('legacy targets use the highest value across defaults and every model, without mutating inputs',()=>{
 const e={...demo.modeles[0].exercices[0],exercice_id:'squat',series:1,mesure:'reps' as const,reps_min:12,reps_max:8,approche:false,intercalaire_de:[],format:'8–12'};
 const p={...demo,catalogue:demo.catalogue.map(x=>x.id==='squat'?{...x,parametres_defaut:e}:x),modeles:[{...demo.modeles[0],exercices:[e]},{...demo.modeles[0],actif_au:'2026-01-01',exercices:[e]}]};
 const before=structuredClone(p),after=normalizeProgram(p);
 assert.deepEqual(p,before);assert.equal(normalizeProgram(after),after);
 for(const m of after.modeles){assert.equal(m.exercices[0].reps_min,12);assert.equal(m.exercices[0].reps_max,12)}
 assert.equal(after.catalogue.find(x=>x.id==='squat')!.parametres_defaut!.reps_max,12);
 assert.equal(compile(after.modeles[0],after,false,-1)[0].reps,12);
});
test('database migration converts all programme targets and prevents ranges from old clients',async()=>{
 const db=new PGlite();try{
 await db.exec(`create role anon; create role authenticated; create role service_role;
 create table public.elan_programs(id int,payload jsonb);
 create table public.elan_exercises(id int,payload jsonb,updated_at timestamptz);
 create table public.elan_sessions(payload jsonb);
 insert into elan_programs values(1,'{"modeles":[{"exercices":[{"reps_min":6,"reps_max":10,"format":"6–10","repos_s":90}]}],"catalogue":[{"parametres_defaut":{"reps_min":20,"reps_max":12}}]}');
 insert into elan_exercises values(1,'{"parametres_defaut":{"reps_min":8,"reps_max":12}}',now());
 insert into elan_sessions values('{"reps_prevues":8,"reps_faites":7}');`);
 await db.exec(readFileSync(new URL('../supabase/migrations/20261130110338_fixed_repetition_targets.sql',import.meta.url),'utf8'));
 const p:any=(await db.query('select payload from elan_programs')).rows[0];
 assert.deepEqual(p.payload.modeles[0].exercices[0],{reps_min:10,reps_max:10,format:'',repos_s:90});assert.equal(p.payload.catalogue[0].parametres_defaut.reps_max,20);
 assert.equal(((await db.query('select payload from elan_exercises')).rows[0] as any).payload.parametres_defaut.reps_min,12);
 await db.exec(`grant select,insert,update on elan_programs to authenticated;set role authenticated;update elan_programs set payload='{"reps_min":5,"reps_max":15}';reset role;`);
 assert.deepEqual(((await db.query('select payload from elan_programs')).rows[0] as any).payload,{reps_min:15,reps_max:15,format:''});
 assert.deepEqual(((await db.query('select payload from elan_sessions')).rows[0] as any).payload,{reps_prevues:8,reps_faites:7});
 }finally{await db.close()}
});
