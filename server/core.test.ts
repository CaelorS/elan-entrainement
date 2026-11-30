import test from 'node:test';
import assert from 'node:assert/strict';
import {createElanHandler,sessionSchema,type Snapshot} from './core.ts';
function fixture(){let state:Snapshot={program:{catalogue:[],modeles:[]},catalogue:[],revision:0,can_write:true};return {read:async()=>structuredClone(state),write:async(program:Snapshot['program'],revision:number)=>{if(revision!==state.revision)throw Error('conflict');state={...state,program,revision:revision+1};return state},readOnly:()=>{state.can_write=false}}}
async function rpc(repo:ReturnType<typeof fixture>,method:string,params:unknown={}){const res=await createElanHandler(repo).fetch(new Request('https://example.test/mcp',{method:'POST',headers:{'content-type':'application/json',accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})}));const body=await res.text();const parsed=JSON.parse(body.startsWith('event:')?body.split('\n').find(l=>l.startsWith('data:'))!.slice(5):body);return parsed}
test('MCP handshake and discovery expose tools with valid input schemas',async()=>{const r=fixture();const init=await rpc(r,'initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'test',version:'1'}});assert.equal(init.result.serverInfo.name,'elan');const list=await rpc(r,'tools/list');assert.equal(list.result.tools.length,11);assert.ok(list.result.tools.find((t:any)=>t.name==='elan_save_session').inputSchema.properties.session)});
test('MCP creates exercises and sessions, rejects stale writes and read-only writes',async()=>{const repo=fixture();const call=(name:string,args:unknown)=>rpc(repo,'tools/call',{name,arguments:args});let r=await call('elan_save_exercise',{revision:0,exercise:{id:'squat',nom:'Squat',type_charge:'barre'}});assert.equal(r.result.structuredContent.revision,1);r=await call('elan_save_session',{revision:1,session:{id:'lower',nom:'Bas du corps',jours:[1,4],exercices:[{exercice_id:'squat',series:3,repetitions:5,mesure:'reps',repos:'03:00',repos_approche:'01:30'}]}});assert.equal(r.result.structuredContent.revision,2);assert.equal((await repo.read()).program.modeles[0].exercices[0].approche_repos_s,90);r=await call('elan_archive_session',{revision:1,id:'lower',archive:true});assert.equal(r.result.isError,true);repo.readOnly();r=await call('elan_archive_session',{revision:2,id:'lower',archive:true});assert.equal(r.result.isError,true)});
test('invalid durations and references cannot create corrupt sessions',async()=>{assert.equal(sessionSchema.safeParse({id:'x',nom:'x',exercices:[{exercice_id:'x',series:2,mesure:'duration',duree:'01:70'}]}).success,false);const repo=fixture();const r=await rpc(repo,'tools/call',{name:'elan_save_session',arguments:{revision:0,session:{id:'x',nom:'x',exercices:[{exercice_id:'missing',series:1,mesure:'duration',duree:'01:00'}]}}});assert.equal(r.result.isError,true);assert.equal((await repo.read()).revision,0)});
test('all advanced parameters round-trip and omitted fields survive legacy edits',async()=>{
 const repo=fixture();const call=async(name:string,args:any)=>(await rpc(repo,'tools/call',{name,arguments:args})).result;
 for(const id of ['main','warm','insert']){const r=await call('elan_save_exercise',{revision:(await repo.read()).revision,exercise:{id,nom:id,type_charge:'poids_corps',audio_nom:id+'.m4a',statut:'actif',reference_kg:10}});assert.ok(!r.isError,JSON.stringify(r));assert.ok(r.structuredContent.exercise.reference_at)}
 const input={id:'full',nom:'Complète',pauses_explicites:true,exercices:[{exercice_id:'main',ordre:10,series:2,mesure:'reps',repetitions:8,repos:'02:00',approche:true,repos_approche:'00:50',angle_deg:90,jours:[1,4],format:'Libre'},{exercice_id:'warm',ordre:20,series:1,mesure:'duration',duree:'00:45',consigne:'Doucement',cote:'gauche',echauffement:true},{exercice_id:'insert',ordre:30,series:1,mesure:'duration',duree:'00:45',intercalaire_de:[10],pause:{approche:true,index:2}},{exercice_id:'warm',ordre:40,series:2,mesure:'duration',durees:['00:20','00:30']}]};
 let r=await call('elan_save_session',{revision:3,session:input});assert.ok(!r.isError,JSON.stringify(r));
 r=await call('elan_get_session',{id:'full'});const first=r.structuredContent;assert.equal(first.session.exercices[2].duree_s,45);assert.equal(first.session.exercices[1].duree_s,45);assert.equal(first.session.exercices[1].cote,'gauche');assert.equal(first.editable_session.exercices[1].cote,'gauche');
 let edit=first.editable_session;edit.nom='Renommée';r=await call('elan_save_session',{revision:first.revision,session:edit});assert.ok(!r.isError,JSON.stringify(r));
 r=await call('elan_get_session',{id:'full'});assert.equal(r.structuredContent.session.nom,'Renommée');assert.deepEqual(r.structuredContent.editable_session.exercices,first.editable_session.exercices);
 assert.equal((await call('elan_list_sessions',{})).structuredContent.sessions.length,1);assert.equal((await repo.read()).program.modeles.length,2);
 edit=r.structuredContent.editable_session;delete edit.exercices[0].angle_deg;delete edit.exercices[1].consigne;
 r=await call('elan_save_session',{revision:r.structuredContent.revision,session:edit});assert.ok(!r.isError,JSON.stringify(r));
 r=await call('elan_get_session',{id:'full'});assert.equal(r.structuredContent.session.exercices[0].angle_deg,90);assert.equal(r.structuredContent.session.exercices[1].consigne,'Doucement');
 edit=r.structuredContent.editable_session;edit.exercices[1].consigne=null;edit.exercices[0].repos_approche=null;
 r=await call('elan_save_session',{revision:r.structuredContent.revision,session:edit});assert.ok(!r.isError,JSON.stringify(r));
 const final=(await call('elan_get_session',{id:'full'})).structuredContent.session;assert.equal(final.exercices[1].consigne,undefined);assert.equal(final.exercices[0].approche_repos_s,undefined);
});
test('advanced invalid combinations and nested references fail without writing',async()=>{
 const repo=fixture();await rpc(repo,'tools/call',{name:'elan_save_exercise',arguments:{revision:0,exercise:{id:'x',nom:'X'}}});
 for(const extra of [{steps:[{exercice_id:'missing',duree:'00:10',consigne:''}]},{durees:['00:10','00:20']},{angle_deg:181},{cycle:{count:2,work:'00:05',rest:'00:05'},durees:['00:10']},{pause:{approche:false,index:1}}]){
 const r=await rpc(repo,'tools/call',{name:'elan_save_session',arguments:{revision:1,session:{id:'x',nom:'X',exercices:[{exercice_id:'x',series:1,mesure:'duration',duree:'00:30',...extra}]}}});assert.ok(r.result?.isError||r.error,JSON.stringify(r));assert.equal((await repo.read()).revision,1);
 }
});
test('reference is discoverable and covers every model field',async()=>{
 const r=await rpc(fixture(),'tools/call',{name:'elan_get_parameters',arguments:{}});assert.ok(!r.result.isError,JSON.stringify(r));assert.equal(r.result.structuredContent.session.properties.exercices.items.properties.steps,undefined);assert.equal(r.result.structuredContent.exercise_formats.length,4);
 const {readFileSync}=await import('node:fs');const types=readFileSync(new URL('../lib/types.ts',import.meta.url),'utf8');
 const {fieldMap,managedFields}=await import('./parameters.ts');
 for(const [type,key] of [['Exercise','exercise'],['Model','session'],['Entry','entry']] as const){
 const body=types.match(new RegExp('export type '+type+'=\\{(.*)\\};'))![1].replace(/\{[^}]*\}/g,'OBJECT');
 const fields=body.split(';').map(s=>s.match(/^(\w+)\??:/)?.[1]).filter(x=>x&&x!=='steps'&&x!=='cycle'&&x!=='reps_min').sort();
 const mapped=[...Object.values(fieldMap[key]),...Object.keys((managedFields as any)[key]??{})].sort();assert.deepEqual(mapped,fields,type);
 }
});

test('history tools are read-only, preserve recorded values and reject invalid filters',async()=>{
 const base=fixture();let writes=0;let allowed=true;const requests:any[]=[];
 const workout={seance_uuid:'done',date:'2026-10-25',seance_id:'lower',nom:'Bas',duree_min:3.5,rpe_global:8,series:[{exercice_id:'squat',reps_prevues:5,reps_faites:4,charge_kg:45,rir_ressenti:0,duree_s:10,approche:true}],retours:[{retour:'ok'}]};
 const repo={...base,write:async(...args:Parameters<typeof base.write>)=>{writes++;return base.write(...args)},history:async(q:any)=>{requests.push(q);if(!allowed)throw Error('History access denied');return q.id?{workout:q.id==='done'?workout:null}:{workouts:[workout],total:1,next_offset:null}}};
 const call=async(name:string,args:any)=>(await rpc(repo,'tools/call',{name,arguments:args})).result;
 const list=(await rpc(repo,'tools/list')).result.tools.filter((t:any)=>['elan_list_workouts','elan_get_workout'].includes(t.name));assert.equal(list.length,2);for(const t of list)assert.equal(t.annotations.readOnlyHint,true);
 let r=await call('elan_list_workouts',{date_from:'2026-10-01',exercise_id:'squat'});assert.equal(r.structuredContent.workouts[0].duree,'03:30');assert.equal(requests[0].limit,20);
 r=await call('elan_get_workout',{id:'done'});assert.equal(r.structuredContent.workout.series[0].reps_faites,4);assert.equal(r.structuredContent.workout.series[0].rir_ressenti,0);assert.equal(r.structuredContent.workout.series[0].duree,'00:10');assert.deepEqual(r.structuredContent.workout.retours,workout.retours);
 assert.equal((await call('elan_get_workout',{id:'other'})).isError,true);
 const before=requests.length;for(const args of [{date_from:'2026-02-30'},{date_from:'2026-10-25',date_to:'2026-10-01'},{limit:51},{offset:-1},{user_id:'other'}]){const r=await rpc(repo,'tools/call',{name:'elan_list_workouts',arguments:args});assert.ok(r.error||r.result.isError)}assert.equal(requests.length,before);
 allowed=false;assert.equal((await call('elan_list_workouts',{})).isError,true);assert.equal(writes,0);
 const {workoutDetail}=await import('./history.ts');assert.equal(workoutDetail({...workout,duree_inconnue:true}).duree,null);
});

test('icon discovery, defaults, manual edits and legacy clients round-trip through MCP',async()=>{
 const repo=fixture();const call=async(name:string,args:any)=>(await rpc(repo,'tools/call',{name,arguments:args})).result;
 const icons=(await call('elan_list_workout_icons',{})).structuredContent.icons;assert.equal(icons.length,20);
 await call('elan_save_exercise',{revision:0,exercise:{id:'squat',nom:'Squat'}});
 const session={id:'lower',nom:'Bas du corps',exercices:[{exercice_id:'squat',series:1,mesure:'reps',repetitions:5}]};
 let r=await call('elan_save_session',{revision:1,session});assert.equal(r.structuredContent.editable_session.icon_id,'lower_body');
 for(const icon of icons){const state=await repo.read();r=await call('elan_save_session',{revision:state.revision,session:{...session,icon_id:icon.id}});assert.equal(r.structuredContent.editable_session.icon_id,icon.id)}
 r=await call('elan_save_session',{revision:(await repo.read()).revision,session});assert.equal(r.structuredContent.editable_session.icon_id,'cardio');
 const before=await repo.read();const bad=await rpc(repo,'tools/call',{name:'elan_save_session',arguments:{revision:before.revision,session:{...session,icon_id:'bogus'}}});assert.ok(bad.error||bad.result?.isError);assert.deepEqual(await repo.read(),before);
});

test('format tool changes all four formats, clears incompatible targets and preserves placement and history versions',async()=>{
 const repo=fixture(),call=async(name:string,args:any)=>(await rpc(repo,'tools/call',{name,arguments:args})).result;
 await call('elan_save_exercise',{revision:0,exercise:{id:'x',nom:'X',unilateral:true}});
 await call('elan_save_session',{revision:1,session:{id:'s',nom:'S',exercices:[{exercice_id:'x',ordre:7,series:2,mesure:'reps',repetitions:10,repos:'02:00',jours:[2,5],note:'À conserver',angle_deg:90},{exercice_id:'x',ordre:8,series:1,mesure:'reps',repetitions:5}]}});
 const original=(await repo.read()).program.modeles[0];
 const formats=[{type:'duration',series:2,duree:'00:30',durees:['00:30','00:40']},{type:'distance',series:1,distance_m:2.5},{type:'execution',series:1},{type:'reps',series:3,repetitions:8}];
 for(const settings of formats){
  const before=await repo.read(),r=await call('elan_set_exercise_format',{revision:before.revision,target:{type:'session',session_id:'s',ordre:7,exercice_id:'x'},settings});assert.ok(!r.isError,JSON.stringify(r));
  const after=await repo.read(),current=after.program.modeles.at(-1)!,e=current.exercices[0];assert.deepEqual(current.exercices[1],original.exercices[1]);assert.equal(e.note,'À conserver');assert.deepEqual(e.jours,[2,5]);assert.equal(e.angle_deg,90);assert.equal(e.ordre,7);assert.equal(r.structuredContent.settings.type,settings.type);assert.equal(after.revision,before.revision+1);assert.equal(after.program.modeles.length,before.program.modeles.length+1);
  assert.equal(e.cycle,undefined);assert.equal(e.steps,undefined);if(settings.type!=='distance')assert.equal(e.distance_m,undefined);if(settings.type!=='duration')assert.equal(e.durees_s,undefined);if(settings.type!=='reps')assert.equal(e.reps_max,0);
 }
 assert.deepEqual((await repo.read()).program.modeles[0].exercices,original.exercices);
});
test('catalogue defaults are writable via both tools, round-trip and do not rewrite sessions',async()=>{
 const repo=fixture(),call=async(name:string,args:any)=>(await rpc(repo,'tools/call',{name,arguments:args})).result;
 let r=await call('elan_save_exercise',{revision:0,exercise:{id:'x',nom:'X',parametres_defaut:{type:'duration',series:2,duree:'00:30'}}});assert.ok(!r.isError,JSON.stringify(r));assert.equal(r.structuredContent.exercise.parametres_defaut.duree_s,30);assert.equal(r.structuredContent.editable_exercise.parametres_defaut.duree,'00:30');
 r=await call('elan_save_exercise',{revision:1,exercise:r.structuredContent.editable_exercise});assert.ok(!r.isError,JSON.stringify(r));
 await call('elan_save_session',{revision:2,session:{id:'s',nom:'S',exercices:[{exercice_id:'x',series:1,mesure:'reps',repetitions:5}]}});
 const original=(await repo.read()).program.modeles;
 r=await call('elan_set_exercise_format',{revision:3,target:{type:'defaults',exercice_id:'x'},settings:{type:'duration',series:1,duree:'00:30'}});assert.ok(!r.isError,JSON.stringify(r));assert.equal(r.structuredContent.exercise.parametres_defaut.duree_s,30);assert.deepEqual((await repo.read()).program.modeles,original);
 const read=(await call('elan_list_exercises',{})).structuredContent.editable_exercises[0];assert.equal(read.parametres_defaut.type,'duration');
 r=await call('elan_save_exercise',{revision:4,exercise:{...read,nom:'Renommé',parametres_defaut:undefined}});assert.equal(r.structuredContent.exercise.parametres_defaut.duree_s,30);
 r=await call('elan_save_exercise',{revision:5,exercise:{...read,parametres_defaut:null}});assert.equal(r.structuredContent.exercise.parametres_defaut,undefined);
});
test('format errors, stale revisions and read-only access never write',async()=>{
 const repo=fixture(),call=(args:any)=>rpc(repo,'tools/call',{name:'elan_set_exercise_format',arguments:args});
 await rpc(repo,'tools/call',{name:'elan_save_exercise',arguments:{revision:0,exercise:{id:'x',nom:'X'}}});
 const target={type:'defaults',exercice_id:'x'},before=await repo.read();
 const invalid=[{type:'duration',series:1,duree:'00:00'},{type:'duration',series:1,duree:'30'},{type:'duration',series:2,duree:'00:30',durees:['00:30']},{type:'reps',series:2,repetitions:0},{type:'distance',series:1,distance_m:-1},{type:'cycle',series:1,cycle:{count:1.5,work:'00:05',rest:'00:05'}},{type:'steps',steps:[{exercice_id:'unknown',duree:'00:30'}]},{type:'steps',steps:[]},{type:'execution',series:1,cycle:{count:2,work:'00:10',rest:'00:05'}}];
 for(const settings of invalid){const r=await call({revision:1,target,settings});assert.ok(r.error||r.result?.isError,JSON.stringify(r));assert.deepEqual(await repo.read(),before)}
 const settings={type:'duration',series:1,duree:'00:30'};
 for(const args of [{revision:0,target,settings},{revision:1,target:{...target,exercice_id:'unknown'},settings},{revision:1,target:{type:'session',session_id:'none',ordre:1,exercice_id:'x'},settings}]){const r=await call(args);assert.ok(r.error||r.result?.isError);assert.deepEqual(await repo.read(),before)}
 repo.readOnly();const r=await call({revision:1,target,settings});assert.equal(r.result.isError,true);assert.equal((await repo.read()).revision,1);
});
test('documented format examples parse and defaults remain compatible with the app',async()=>{
 const {exerciseFormatsReference,exerciseFormatSchema,formatEntry}=await import('./exercise-formats.ts');
 const {parameterReference}=await import('./parameters.ts');const ref=parameterReference();assert.equal(ref.exercise_formats.length,4);assert.ok((ref.exercise as any).properties.parametres_defaut);
 for(const f of exerciseFormatsReference){const parsed=exerciseFormatSchema.parse(f.example),entry=formatEntry('knee_to_wall',parsed);assert.equal(entry.exercice_id,'knee_to_wall');assert.ok(entry.series>=1);assert.ok(entry.mesure);assert.equal(entry.format,'')}
});
test('changing an intercalaire keeps its assigned pause and rejects an incompatible sequence',async()=>{
 const repo=fixture(),call=async(name:string,args:any)=>(await rpc(repo,'tools/call',{name,arguments:args})).result;
 await call('elan_save_exercise',{revision:0,exercise:{id:'x',nom:'X',unilateral:true}});
 await call('elan_save_session',{revision:1,session:{id:'s',nom:'S',pauses_explicites:true,exercices:[{exercice_id:'x',ordre:4,series:3,mesure:'reps',repetitions:5,repos:'02:00'},{exercice_id:'x',ordre:9,series:1,mesure:'duration',duree:'01:40',intercalaire_de:[4],pause:{approche:false,index:2},jours:[1]}]}});
 const target={type:'session',session_id:'s',ordre:9,exercice_id:'x'};
 const r=await call('elan_set_exercise_format',{revision:2,target,settings:{type:'duration',series:1,duree:'00:30'}});assert.ok(!r.isError,JSON.stringify(r));const e=(await repo.read()).program.modeles.at(-1)!.exercices[1];assert.deepEqual(e.intercalaire_de,[4]);assert.deepEqual(e.pause,{approche:false,index:2});assert.deepEqual(e.jours,[1]);assert.equal(e.cycle,undefined);assert.equal(e.duree_s,30);
 const before=await repo.read();for(const args of [{target,settings:{type:'steps',steps:[{exercice_id:'x',duree:'00:30'}]}},{target:{...target,ordre:99},settings:{type:'duration',series:1,duree:'00:30'}}]){const bad=await call('elan_set_exercise_format',{revision:3,...args});assert.equal(bad.isError,true);assert.deepEqual(await repo.read(),before)}
});

test('legacy repository reads expose explicit timed exercises and subsequent writes retain normalized mappings',async()=>{
 const repo=fixture(),call=async(name:string,args:any)=>(await rpc(repo,'tools/call',{name,arguments:args})).result;
 await call('elan_save_exercise',{revision:0,exercise:{id:'x',nom:'X',unilateral:true}});
 await call('elan_save_session',{revision:1,session:{id:'s',nom:'S',exercices:[{exercice_id:'x',series:1,mesure:'duration',duree:'00:30'}]}});
 const old=await repo.read();old.program.modeles[0].exercices[0].steps=[{exercice_id:'x',duree_s:30,consigne:'Gauche',cote:'gauche'},{exercice_id:'x',duree_s:30,consigne:'Droite',cote:'droite'}];await repo.write(old.program,2);
 const read=(await call('elan_get_session',{id:'s'})).structuredContent;
 assert.equal(read.session.exercices.length,2);assert.deepEqual(read.session.exercices.map((e:any)=>e.cote),['gauche','droite']);assert.ok(read.session.exercices.every((e:any)=>!e.steps&&!e.cycle));
 const save=await call('elan_save_session',{revision:3,session:read.editable_session});assert.ok(!save.isError,JSON.stringify(save));assert.deepEqual(save.structuredContent.editable_session.exercices,read.editable_session.exercices);
});

test('MCP accepts sequential inserts in one recovery and rejects a final-set pause',async()=>{
 const repo=fixture(),call=async(name:string,args:unknown)=>(await rpc(repo,'tools/call',{name,arguments:args})).result;
 await call('elan_save_exercise',{revision:0,exercise:{id:'x',nom:'Exercice'}});
 const entries=[{exercice_id:'x',ordre:1,series:3,mesure:'reps',repetitions:5,repos:'02:00'},...[2,3].map(ordre=>({exercice_id:'x',ordre,series:1,mesure:'duration',duree:'00:40',intercalaire_de:[1],pause:{approche:false,index:1}}))];
 const saved=await call('elan_save_session',{revision:1,session:{id:'strength',nom:'Renforcement',pauses_explicites:true,exercices:entries}});
 assert.ok(!saved.isError,JSON.stringify(saved));
 const last=await call('elan_save_session',{revision:2,session:{id:'strength',nom:'Renforcement',pauses_explicites:true,exercices:entries.map(e=>e.ordre===3?{...e,pause:{approche:false,index:3}}:e)}});
 assert.equal(last.isError,true);assert.equal((await repo.read()).revision,2);
});

test('fixed repetitions round-trip and every MCP response hides legacy range aliases',async()=>{
 const repo=fixture(),call=(name:string,args:unknown)=>rpc(repo,'tools/call',{name,arguments:args});
 await call('elan_save_exercise',{revision:0,exercise:{id:'x',nom:'X',parametres_defaut:{type:'reps',series:1,repetitions:20}}});
 const saved=await call('elan_save_session',{revision:1,session:{id:'s',nom:'S',exercices:[{exercice_id:'x',series:2,mesure:'reps',repetitions:12}]}});
 assert.ok(!saved.result.isError,JSON.stringify(saved));
 const read=await call('elan_get_session',{id:'s'}),body=read.result.structuredContent;
 assert.equal(body.session.exercices[0].repetitions,12);assert.equal(body.editable_session.exercices[0].repetitions,12);
 assert.equal(body.exercises[0].parametres_defaut.repetitions,20);
 assert.ok(!JSON.stringify(body).includes('reps_min'));assert.ok(!JSON.stringify(body).includes('reps_max'));
 const wrong=await call('elan_save_session',{revision:2,session:{id:'s',nom:'S',exercices:[{exercice_id:'x',series:2,mesure:'reps',reps_min:8,reps_max:12}]}});
 assert.ok(wrong.result.isError);assert.equal((await repo.read()).revision,2);
});

test('MCP custom approaches round-trip, preserve omitted settings and validate variable pause counts',async()=>{
 const repo=fixture(),call=(name:string,args:unknown)=>rpc(repo,'tools/call',{name,arguments:args});
 await call('elan_save_exercise',{revision:0,exercise:{id:'x',nom:'X',type_charge:'barre'}});
 const approches=[{charge_pct:40,repetitions:10,repos:'00:30'},{charge_pct:60,repetitions:6,repos:'00:45'},{charge_pct:80,repetitions:3,repos:'01:00'},{charge_pct:95,repetitions:1,repos:'01:30'}];
 let r=await call('elan_save_session',{revision:1,session:{id:'s',nom:'S',pauses_explicites:true,exercices:[{exercice_id:'x',ordre:1,mesure:'reps',series:2,repetitions:5,approches,repos:'02:00'},{exercice_id:'x',ordre:2,mesure:'duration',series:1,duree:'00:20',intercalaire_de:[1],pause:{approche:true,index:4}}]}});
 assert.ok(!r.result.isError,JSON.stringify(r));assert.equal(r.result.structuredContent.editable_session.exercices[0].approche,true);assert.deepEqual(r.result.structuredContent.editable_session.exercices[0].approches,approches);
 const session=r.result.structuredContent.editable_session;delete session.exercices[0].approches;
 r=await call('elan_save_session',{revision:2,session});assert.ok(!r.result.isError,JSON.stringify(r));assert.deepEqual(r.result.structuredContent.editable_session.exercices[0].approches,approches);
 r=await call('elan_set_exercise_format',{revision:3,target:{type:'defaults',exercice_id:'x'},settings:{type:'reps',series:3,repetitions:8,approches:approches.slice(0,2)}});assert.ok(!r.result.isError,JSON.stringify(r));assert.deepEqual(r.result.structuredContent.settings.approches,approches.slice(0,2));
 const invalid=await call('elan_set_exercise_format',{revision:4,target:{type:'session',session_id:'s',ordre:1,exercice_id:'x'},settings:{type:'reps',series:2,repetitions:5,approches:approches.slice(0,1)}});assert.ok(invalid.result.isError,'cannot orphan the insert in approach four');
 const malformed=await call('elan_set_exercise_format',{revision:4,target:{type:'defaults',exercice_id:'x'},settings:{type:'reps',series:1,repetitions:5,approches:[{charge_pct:-1,repetitions:0,repos:'00:30'}]}});assert.ok(malformed.result.isError);assert.equal((await repo.read()).revision,4);
});

test('last-set rest round-trips, inherits session, validates final inserts and supports all format tools',async()=>{
 const repo=fixture();const call=async(name:string,args:any)=>(await rpc(repo,'tools/call',{name,arguments:args})).result;
 await call('elan_save_exercise',{revision:0,exercise:{id:'main',nom:'Main'}});
 const input={id:'finalrest',nom:'Final rest',repos_apres_derniere_serie:true,pauses_explicites:true,exercices:[{exercice_id:'main',ordre:1,series:1,mesure:'reps',repetitions:10,repos:'01:00'},{exercice_id:'main',ordre:2,series:1,mesure:'duration',duree:'00:20',intercalaire_de:[1],pause:{approche:false,index:1}}]};
 let r=await call('elan_save_session',{revision:1,session:input});assert.ok(!r.isError,JSON.stringify(r));
 let read=await call('elan_get_session',{id:input.id});assert.equal(read.structuredContent.editable_session.repos_apres_derniere_serie,true);
 let edit=read.structuredContent.editable_session;edit.exercices[0].repos_apres_derniere_serie=false;
 r=await call('elan_save_session',{revision:2,session:edit});assert.equal(r.isError,true); // must relocate the insert first
 edit.exercices[0].repos_apres_derniere_serie=null;
 r=await call('elan_save_session',{revision:2,session:edit});assert.ok(!r.isError,JSON.stringify(r));
 for(const settings of [{type:'duration',series:1,duree:'00:30'},{type:'distance',series:1,distance_m:2},{type:'execution',series:1},{type:'reps',series:1,repetitions:4}]){
  const revision=(await repo.read()).revision;
  r=await call('elan_set_exercise_format',{revision,target:{type:'defaults',exercice_id:'main'},settings:{...settings,repos:'00:10',repos_apres_derniere_serie:true}});
  assert.ok(!r.isError,JSON.stringify(r));assert.equal(r.structuredContent.settings.repos_apres_derniere_serie,true);
 }
 read=await call('elan_get_session',{id:input.id});assert.equal(read.structuredContent.editable_session.repos_apres_derniere_serie,true);
 assert.notEqual(read.structuredContent.editable_session.duree_estimee,'00:00');
});
