import test from 'node:test';
import assert from 'node:assert/strict';
import {reconstructHistoricalEstimate} from '../lib/historical-estimate.ts';
import type {Exercise,Entry,Model,Program,Session,Row} from '../lib/types.ts';
const ex={id:'a',nom:'Exercice',categorie:'force',type_charge:'halteres',unilateral:false} as Exercise;
const entry={exercice_id:'a',ordre:1,mesure:'reps',series:3,reps_min:10,reps_max:10,duree_s:0,repos_s:60,approche:false,intercalaire_de:[],note:'',format:''} as Entry;
const model={id:'m',version:1,exercices:[entry],pauses_explicites:true} as Model;
const program:Program={catalogue:[ex],modeles:[model]};
const row=(index=1)=>({exercice_id:'a',index_serie:index,cote:'bilateral',approche:false,intercalaire:false,duree_s:1} as Row);
const session={seance_id:'m',seance_version:1,date:'2026-11-30',duree_min:4,statut:'terminee',series:[row(1),row(2)]} as Session;
test('partial historical workout counts only performed sets, with no final rest',()=>{
 const result=reconstructHistoricalEstimate(session,program)!;
 assert.equal(result.base_s,178);assert.equal(result.source,'historique_reconstitue');
 assert.equal(result.actif_s,null);assert.equal(result.pauses_s,null);
 if(result.source==='historique_reconstitue'){assert.equal(result.ecoule_s,240);assert.equal(result.partielle,true)}
 // Theoretical effort is not inferred from actual elapsed seconds.
 assert.equal(reconstructHistoricalEstimate({...session,series:session.series.map(r=>({...r,duree_s:500}))},program)?.base_s,178);
});
test('historical bootstrap rejects absent/ambiguous versions, unmatched logs and unknown durations',()=>{
 assert.equal(reconstructHistoricalEstimate({...session,duree_inconnue:true},program),undefined);
 assert.equal(reconstructHistoricalEstimate({...session,seance_version:2},program),undefined);
 assert.equal(reconstructHistoricalEstimate(session,{...program,modeles:[model,model]}),undefined);
 assert.equal(reconstructHistoricalEstimate({...session,series:[{...row(),exercice_id:'unknown'}]},program),undefined);
 assert.equal(reconstructHistoricalEstimate({...session,estimation:{version:1,base_s:100,actif_s:200,pauses_s:0,coefficient:1,eligible:true}},program),undefined);
});
test('historical bilateral rows restore old laterality, without changing the programme',()=>{
 const p={...program,catalogue:[{...ex,unilateral:true}]};
 assert.equal(reconstructHistoricalEstimate(session,p)?.base_s,178);
 assert.equal(p.catalogue[0].unilateral,true);assert.equal(model.exercices[0].cote,undefined);
});
test('logged fillers share recovery and can evidence a final recovery',()=>{
 const filler={...ex,id:'b',categorie:'mobilite',type_charge:'aucune'};
 const e={...entry,exercice_id:'b',ordre:2,series:1,mesure:'duration' as const,duree_s:40,intercalaire_de:[1],pause:{approche:false,index:1}};
 const p={catalogue:[ex,filler],modeles:[{...model,exercices:[entry,e]}]};
 const s={...session,series:[row(),{...row(),exercice_id:'b',intercalaire:true}]};
 assert.equal(reconstructHistoricalEstimate(s,p)?.base_s,115); // 5 preparation + 50 effort + 60 shared recovery
});
