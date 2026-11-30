import {hasFinalRest} from './final-rest.ts';
import {approachSets} from './approaches.ts';
import type {Model} from './types.ts';
// Older programmes assigned inserts after the final set. Move those occurrences
// into real recovery slots; several inserts can follow one another in a pause.
export function relocateFinalPauses(model:Model):Model{
 if(!model.pauses_explicites)return model;
 const roots=model.exercices.filter(e=>!e.intercalaire_de.length);
 const slots=roots.flatMap(e=>[
  ...approachSets(e).flatMap((a,i)=>a.repos_s>0?[{parent:e.ordre,approche:true,index:i+1}]:[]),
  ...(e.repos_s>0?Array.from({length:Math.max(0,e.series-(hasFinalRest(e,model)?0:1))},(_,i)=>({parent:e.ordre,approche:false,index:i+1})):[])
 ]);
 const key=(s:typeof slots[number])=>`${s.parent}:${s.approche}:${s.index}`;
 const count=new Map<string,number>();
 for(const e of model.exercices)if(e.pause){const k=key({parent:e.intercalaire_de[0],...e.pause});count.set(k,(count.get(k)??0)+1)}
 let changed=false;
 const exercices=model.exercices.map(e=>{
  if(!e.pause||!e.intercalaire_de.length)return e;
  const parent=roots.find(p=>p.ordre===e.intercalaire_de[0]);
  if(!parent||slots.some(s=>s.parent===parent.ordre&&s.approche===e.pause!.approche&&s.index===e.pause!.index))return e;
  changed=true;
  const candidates=[...slots].sort((a,b)=>(count.get(key(a))??0)-(count.get(key(b))??0)||Number(b.parent===parent.ordre)-Number(a.parent===parent.ordre)||Math.abs(a.parent-parent.ordre)-Math.abs(b.parent-parent.ordre));
  const slot=candidates[0];
  // With no recovery at all, preserve the activity as an explicit exercise.
  if(!slot)return {...e,intercalaire_de:[],pause:undefined,repos_s:0};
  count.set(key(slot),(count.get(key(slot))??0)+1);
  return {...e,intercalaire_de:[slot.parent],pause:{approche:slot.approche,index:slot.index}};
 });
 return changed?{...model,exercices}:model;
}
