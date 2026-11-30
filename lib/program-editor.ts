import type {Entry,Exercise,Model,Session} from './types.ts';
import {changeExerciseFormat,entryParameterError} from './exercise-format.ts';
import {orderedEntries} from './library.ts';

export function patchEntries(model:Model,orders:number[],patch:Partial<Entry>):Model{
 return {...model,exercices:model.exercices.map(e=>orders.includes(e.ordre)?{...e,...patch,format:'',duree_totale_s:undefined,repos_total_s:undefined,...(patch.duree_s!==undefined?{durees_s:undefined}:{}),...(e.intercalaire_de.length?{repos_s:0}:{})}:e)};
}
export function changeEntryFormats(model:Model,orders:number[],format:Entry['mesure'],catalogue:Exercise[]):Model{
 return {...model,exercices:model.exercices.map(e=>{const ex=catalogue.find(x=>x.id===e.exercice_id);return ex&&format&&orders.includes(e.ordre)?changeExerciseFormat(ex,e,format):e})};
}
// The workout engine sorts by ordre: renumber the whole block and its links.
export function reorderBlock(model:Model,source:number,target:number,after=false):Model{
 const roots=model.exercices.filter(e=>!e.intercalaire_de.length);
 const item=roots.find(e=>e.ordre===source),anchor=roots.find(e=>e.ordre===target);
 if(!item||!anchor||source===target)return model;
 const next=roots.filter(e=>e!==item);next.splice(next.indexOf(anchor)+(after?1:0),0,item);
 const entries=orderedEntries({...model,exercices:[...next,...model.exercices.filter(e=>e.intercalaire_de.length)]});
 const ids=new Map(entries.map((e,i)=>[e.ordre,i+1]));
 return {...model,exercices:entries.map((e,i)=>({...e,ordre:i+1,intercalaire_de:e.intercalaire_de.map(id=>ids.get(id)??id)}))};
}
export function editorError(model:Model,catalogue:Exercise[]):string|null{
 if(!model.nom.trim())return 'Donne un nom à la séance.';
 for(const e of model.exercices){const ex=catalogue.find(x=>x.id===e.exercice_id);if(!ex)return 'Un exercice est introuvable dans ton catalogue.';const error=entryParameterError(ex,e);if(error)return ex.nom+' : '+error;if(e.angle_deg!==undefined&&(!Number.isFinite(e.angle_deg)||e.angle_deg<0||e.angle_deg>180))return ex.nom+' : indique un angle entre 0 et 180°.'}
 for(const ex of catalogue)if(!ex.nom.trim()||ex.reference_kg!==undefined&&(!Number.isFinite(ex.reference_kg)||ex.reference_kg<0||ex.reference_kg>2000))return 'Vérifie le nom et la charge de référence des exercices.';
 return null;
}
export function editorConflict(base:Model,current:Model|undefined,baseCatalogue:Exercise[],currentCatalogue:Exercise[],changes:Exercise[]):boolean{
 return JSON.stringify(base)!==JSON.stringify(current)||changes.some(ex=>JSON.stringify(baseCatalogue.find(x=>x.id===ex.id))!==JSON.stringify(currentCatalogue.find(x=>x.id===ex.id)));
}
export function referenceWeight(ex:Exercise,sessions:Session[]):number|undefined{
 const last=[...sessions].sort((a,b)=>(b.date+b.heure_debut).localeCompare(a.date+a.heure_debut)).flatMap(s=>s.series.filter(r=>r.exercice_id===ex.id&&!r.approche&&!r.echauffement)).find(r=>r.charge_applicable!==false);
 return ex.reference_kg!==undefined&&(!last||(ex.reference_at??0)>new Date(last.heure_debut).getTime())?ex.reference_kg:last?.charge_kg;
}
