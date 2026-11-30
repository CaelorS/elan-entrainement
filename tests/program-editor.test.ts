import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {patchEntries,changeEntryFormats,reorderBlock,editorConflict,editorError} from '../lib/program-editor.ts';
import {explicitPauses} from '../lib/pause-slots.ts';
import type {Program} from '../lib/types.ts';
const p=JSON.parse(readFileSync(new URL('../public/data/programme.json',import.meta.url),'utf8')) as Program;
const model=explicitPauses(p.modeles.find(m=>m.id==='bas_lourde')!,p.catalogue);
test('bulk duration conversion clears obsolete targets and does not edit other rows or shared catalogue',()=>{
 const row=model.exercices.find(e=>!e.intercalaire_de.length&&e.reps_max>0)!;
 const snapshot=JSON.stringify(p);const next=changeEntryFormats(model,[row.ordre],'duration',p.catalogue);
 const edited=next.exercices.find(e=>e.ordre===row.ordre)!;
 assert.equal(edited.mesure,'duration');assert.ok(edited.duree_s>0);assert.equal(edited.reps_max,0);assert.equal(edited.approche,false);
 for(const e of model.exercices.filter(e=>e.ordre!==row.ordre))assert.deepEqual(next.exercices.find(x=>x.ordre===e.ordre),e);
 assert.equal(JSON.stringify(p),snapshot);
});
test('bulk rest changes cannot add rest inside an insert',()=>{
 const next=patchEntries(model,model.exercices.map(e=>e.ordre),{repos_s:120});
 assert.ok(next.exercices.filter(e=>e.intercalaire_de.length).every(e=>e.repos_s===0));
 assert.ok(next.exercices.filter(e=>!e.intercalaire_de.length).every(e=>e.repos_s===120));
});
test('moving a block changes engine order and preserves insert parents and pause indexes',()=>{
 const roots=model.exercices.filter(e=>!e.intercalaire_de.length);const next=reorderBlock(model,roots[0].ordre,roots[1].ordre,true);
 assert.equal(next.exercices.filter(e=>!e.intercalaire_de.length)[1].exercice_id,roots[0].exercice_id);
 const newRoots=next.exercices.filter(e=>!e.intercalaire_de.length);
 assert.equal([...newRoots].sort((a,b)=>a.ordre-b.ordre)[1].exercice_id,roots[0].exercice_id);
 for(const e of model.exercices.filter(e=>e.intercalaire_de.length)){const oldParent=model.exercices.find(x=>x.ordre===e.intercalaire_de[0])!;const parent=newRoots.find(x=>x.exercice_id===oldParent.exercice_id)!;assert.ok(next.exercices.some(x=>x.exercice_id===e.exercice_id&&x.intercalaire_de[0]===parent.ordre&&JSON.stringify(x.pause)===JSON.stringify(e.pause)))}
});
test('a remote change to this session or an edited shared exercise blocks save but unrelated changes do not',()=>{
 const ex=p.catalogue[0],changes=[{...ex,nom:'Nouveau nom'}];
 assert.equal(editorConflict(model,model,p.catalogue,p.catalogue,changes),false);
 assert.equal(editorConflict(model,{...model,version:model.version+1},p.catalogue,p.catalogue,changes),true);
 assert.equal(editorConflict(model,model,p.catalogue,p.catalogue.map(x=>x.id===ex.id?{...x,nom:'Modifié ailleurs'}:x),changes),true);
 assert.equal(editorConflict(model,model,p.catalogue,p.catalogue.map(x=>x.id!==ex.id?{...x,nom:'Autre'}:x),changes),false);
 assert.equal(editorConflict(model,undefined,p.catalogue,p.catalogue,changes),true);
});
test('invalid or cleared values cannot be saved',()=>{
 const root=model.exercices.find(e=>!e.intercalaire_de.length)!;
 assert.ok(editorError(patchEntries(model,[root.ordre],{series:NaN}),p.catalogue));
 assert.ok(editorError({...model,nom:' '},p.catalogue));
 assert.ok(editorError(model,p.catalogue.map((x,i)=>i?x:{...x,reference_kg:NaN})));
});
