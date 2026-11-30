import type {Session,Program,Task,Row} from './types.ts';
import {compile} from './engine.ts';
import {explicitPauses} from './pause-slots.ts';
import {taskEstimate} from './workout-estimate.ts';
import {hasFinalRest} from './final-rest.ts';

// Administrative bootstrap only. Never infer historical targets from actual elapsed
// set durations: that would make the denominator depend on the measured outcome.
export function reconstructHistoricalEstimate(session:Session,program:Program):Session['estimation']{
 if(session.estimation||session.duree_inconnue||!Number.isFinite(session.duree_min)||session.duree_min<=0||!session.series.length)return undefined;
 const versions=program.modeles.filter(m=>m.id===session.seance_id&&m.version===session.seance_version);
 if(versions.length!==1)return undefined;
 const model=structuredClone(versions[0]);
 // Catalogue laterality is not versioned. A recorded bilateral execution is
 // explicit evidence of the old setting; a single left side is not.
 for(const e of model.exercices){
  const rows=session.series.filter(r=>r.exercice_id===e.exercice_id&&!!r.intercalaire===!!e.intercalaire_de.length);
  if(!e.cote&&rows.length&&rows.every(r=>r.cote==='bilateral'))e.cote='bilateral';
 }
 const tasks=compile(explicitPauses(model,program.catalogue),program,false,new Date(session.date+'T12:00:00Z').getUTCDay());
 const key=(id:string,index:number,side:string,approach:boolean,filler:boolean)=>JSON.stringify([id,index,side,approach,filler]);
 const rowKey=(r:Row)=>key(r.exercice_id,r.index_serie,r.cote,!!r.approche,!!r.intercalaire);
 const counts=new Map<string,number>();
 for(const r of session.series){const k=rowKey(r);counts.set(k,(counts.get(k)??0)+1)}
 let planned=0,matched=0;
 function keep(t:Task,filler=false){
  planned++;const k=key(t.ex.id,t.index,t.side,!!t.approach,filler),n=counts.get(k)??0;
  if(n<=0)return false;counts.set(k,n-1);matched++;return true;
 }
 const selected=new Set<Task>();const fillers=new Map<Task,Task[]>();
 for(const t of tasks){if(t.kind==='set'&&keep(t))selected.add(t);else if(t.kind==='rest')fillers.set(t,(t.fillers??[]).filter(f=>keep(f,true)))}
 // Unknown/ambiguous historical rows must not disappear silently.
 if([...counts.values()].some(n=>n>0)||!selected.size)return undefined;
 const kept:Task[]=[];
 for(let i=0;i<tasks.length;i++){
  const t=tasks[i];
  if(t.kind==='set'){if(selected.has(t))kept.push(t);continue}
  const later=tasks.slice(i+1).filter(x=>selected.has(x));
  if(t.kind==='rest'){
   const fs=fillers.get(t)??[];
   const sameBlock=later.some(x=>x.entry.ordre===t.entry.ordre);
   // No recovery after the last performed set unless explicitly requested,
   // or evidenced by an actual recorded filler in this pause.
   if(fs.length||selected.has(tasks[i-1])&&(sameBlock||hasFinalRest(t.entry,model)))kept.push({...t,fillers:fs});
  }else if(later.length&&kept.some(x=>x.kind==='set'&&x.entry.ordre===t.entry.ordre))kept.push(t);
 }
 const base=taskEstimate(kept,5).base;if(!(base>0))return undefined;
 return {version:1,source:'historique_reconstitue',reconstruction_version:1,base_s:base,ecoule_s:session.duree_min*60,actif_s:null,pauses_s:null,coefficient:null,eligible:true,partielle:matched<planned||session.statut!=='terminee',transition_s:5};
}
