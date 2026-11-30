import {compile} from './engine.ts';
import {approachRest,measureFor,estimatedSeconds} from './activity.ts';
import type {Model,Entry} from './types.ts';
export function orderedEntries(model:Model){
 const roots=model.exercices.filter(e=>!e.intercalaire_de.length);const linked=new Set<number>();
 const result:Entry[]=[];
 for(const root of roots){result.push(root);for(const e of model.exercices.filter(e=>e.intercalaire_de.includes(root.ordre))){if(!linked.has(e.ordre)){result.push(e);linked.add(e.ordre)}}}
 return [...result,...model.exercices.filter(e=>e.intercalaire_de.length&&!linked.has(e.ordre))];
}
export function moveEntry(model:Model,order:number,direction:number):Model{
 const source=model.exercices.find(e=>e.ordre===order);if(!source)return model;
 const peers=model.exercices.filter(e=>source.intercalaire_de.length?e.intercalaire_de.length&&e.intercalaire_de.some(x=>source.intercalaire_de.includes(x)):!e.intercalaire_de.length);
 const index=peers.findIndex(e=>e.ordre===order),other=peers[index+direction];if(!other)return model;
 const entries=[...model.exercices],a=entries.indexOf(source),b=entries.indexOf(other);[entries[a],entries[b]]=[entries[b],entries[a]];
 const ids=new Map(entries.map((e,i)=>[e.ordre,i+1]));return {...model,exercices:entries.map((e,i)=>({...e,ordre:i+1,intercalaire_de:e.intercalaire_de.map(x=>ids.get(x)??x)}))};
}

export function previewDrop(model:Model,source:number,target:number,insert:boolean,after=false):Entry[]{
 if(source===target)return orderedEntries(model);
 const entries=orderedEntries(model),item=entries.find(e=>e.ordre===source),anchor=entries.find(e=>e.ordre===target);if(!item||!anchor)return entries;
 const next=entries.filter(e=>e.ordre!==source);let index=next.findIndex(e=>e.ordre===target);
 const parent=anchor.intercalaire_de[0]??anchor.ordre;
 const moved={...item,intercalaire_de:insert?[parent]:[]};
 next.splice(insert||after?index+1:index,0,moved);
 return orderedEntries({...model,exercices:next});
}
export function dropEntry(model:Model,source:number,target:number,insert:boolean,after=false):Model{
 const next=previewDrop(model,source,target,insert,after);
 const ids=new Map(next.map((e,i)=>[e.ordre,i+1]));return {...model,exercices:next.map((e,i)=>({...e,ordre:i+1,intercalaire_de:e.intercalaire_de.map(x=>ids.get(x)??x)}))};
}
export function duplicateInsert(model:Model,order:number):Model{
 const source=model.exercices.find(e=>e.ordre===order);if(!source?.intercalaire_de.length)return model;
 const copy={...structuredClone(source),pause:undefined,ordre:Math.max(...model.exercices.map(e=>e.ordre))+1};return {...model,exercices:[...model.exercices,copy]};
}
export function restBudget(model:Model,catalogue:import('./types.ts').Exercise[]){
 const tasks=compile(model,{catalogue,modeles:[model]},false,-1,false);
 const slots=tasks.filter(t=>t.kind==='rest').map(t=>({order:t.entry.ordre,seconds:t.seconds,approach:t.approach,index:t.index,used:false,consumed:0}));
 const reports=model.exercices.filter(e=>!e.intercalaire_de.length).map(e=>({order:e.ordre,available:slots.filter(s=>s.order===e.ordre).reduce((n,s)=>n+s.seconds,0),required:0,missing:0,extraSlots:0,conflicts:[] as {exerciseId:string;approach:boolean;index:number;available:number;required:number;missing:number;unplaced:boolean}[]}));
 if(model.pauses_explicites){
  for(const e of model.exercices.filter(e=>e.intercalaire_de.length)){
   const seconds=exerciseDuration(catalogue.find(ex=>ex.id===e.exercice_id),e);
   const report=reports.find(r=>r.order===e.intercalaire_de[0]);if(!report)continue;
   report.required+=seconds;
   const slot=slots.find(s=>s.order===e.intercalaire_de[0]&&s.approach===e.pause?.approche&&s.index===e.pause?.index);
   const required=seconds+(slot?.consumed??0);
   if(!slot){report.extraSlots++;report.missing+=seconds;}else{report.missing+=Math.max(0,required-slot.seconds)-Math.max(0,slot.consumed-slot.seconds);slot.consumed=required;slot.used=true}
   if(!slot||required>slot.seconds)report.conflicts.push({exerciseId:e.exercice_id,approach:e.pause?.approche??false,index:e.pause?.index??0,available:slot?.seconds??0,required,missing:Math.max(0,required-(slot?.seconds??0)),unplaced:!slot});
  }
  return {reports,slots};
 }
 for(const e of model.exercices.filter(e=>e.intercalaire_de.length).sort((a,b)=>a.intercalaire_de.length-b.intercalaire_de.length)){
  const ex=catalogue.find(x=>x.id===e.exercice_id);if(!ex)continue;
  const perSide=(i:number)=>e.cycle?e.cycle.count*(e.cycle.work_s+e.cycle.rest_s):measureFor(ex,e)==='duration'?(e.durees_s?.[i]??e.duree_s):measureFor(ex,e)==='distance'?Math.max(20,(e.distance_m??0)*10):measureFor(ex,e)==='reps'?Math.max(10,e.reps_max*5):30;
  const durations=Array.from({length:e.series},(_,i)=>Math.ceil(perSide(i)*(e.cote?1:ex.unilateral?2:1)));
  const eligible=slots.filter(s=>e.intercalaire_de.includes(s.order));const total=durations.reduce((n,v)=>n+v,0);
  const groups=eligible.some(s=>s.seconds>=total)?[total]:durations;
  for(const seconds of groups){const free=eligible.filter(s=>!s.used).sort((a,b)=>Number(b.seconds>=seconds)-Number(a.seconds>=seconds)||a.seconds-b.seconds);const slot=free[0];const report=reports.find(r=>r.order===(slot?.order??e.intercalaire_de[0]));if(!report)continue;report.required+=seconds;if(!slot){report.extraSlots++;report.missing+=seconds;continue}slot.used=true;report.missing+=Math.max(0,seconds-slot.seconds);}
 }
 return {reports,slots};
}
export function fitRest(model:Model,catalogue:import('./types.ts').Exercise[],orders?:number[]):Model{
 const {reports}=restBudget(model,catalogue);
 const fixed={...model,exercices:model.exercices.map(e=>{
  const report=reports.find(r=>r.order===e.ordre);
  if(!report||orders&&!orders.includes(e.ordre)||!report.missing||report.extraSlots)return e;
  if(!model.pauses_explicites)return {...e,repos_s:e.repos_s+report.missing,...(e.approches?{approches:e.approches.map(a=>({...a,repos_s:a.repos_s+report.missing}))}:{approche_repos_s:approachRest(e)+report.missing})};
  const approachMissing=Math.max(0,...report.conflicts.filter(c=>c.approach).map(c=>c.missing));
  const workMissing=Math.max(0,...report.conflicts.filter(c=>!c.approach).map(c=>c.missing));
  if(e.approches)return {...e,repos_s:e.repos_s+workMissing,approches:e.approches.map((a,i)=>({...a,repos_s:a.repos_s+Math.max(0,...report.conflicts.filter(c=>c.approach&&c.index===i+1).map(c=>c.missing))}))};
  return {...e,repos_s:e.repos_s+workMissing,...(approachMissing||workMissing&&e.approche&&e.approche_repos_s===undefined?{approche_repos_s:approachRest(e)+approachMissing}:{})};
 })};
 return withRestTotals(fixed,catalogue);
}
export function withRestTotals(fixed:Model,catalogue:import('./types.ts').Exercise[]):Model{
 const final=restBudget(fixed,catalogue).reports;
 return {...fixed,exercices:fixed.exercices.map(e=>({...e,repos_total_s:final.find(r=>r.order===e.ordre)?.available??0,duree_totale_s:exerciseDuration(catalogue.find(x=>x.id===e.exercice_id),e,fixed,catalogue)}))};
}

// Warn only about a new or worsened shortage, not an unrelated pre-existing one.
export function newRestIssues(draft:Model,catalogue:import('./types.ts').Exercise[],previous?:Model,previousCatalogue=catalogue){
 const keyed=(model:Model,cat:typeof catalogue)=>{const counts=new Map<string,number>();return restBudget(model,cat).reports.map(report=>{const id=model.exercices.find(e=>e.ordre===report.order)!.exercice_id;const n=counts.get(id)??0;counts.set(id,n+1);return {key:`${id}:${n}`,report}})};
 const old=new Map(previous?keyed(previous,previousCatalogue).map(x=>[x.key,x.report]):[]);
 return keyed(draft,catalogue).filter(({key,report})=>{const before=old.get(key);return (report.missing>0||report.extraSlots>0)&&(!before||report.missing>before.missing||report.extraSlots>before.extraSlots)}).map(x=>x.report);
}

export function exerciseDuration(ex:import('./types.ts').Exercise|undefined,entry:Entry,model?:Model,catalogue:import('./types.ts').Exercise[]=ex?[ex]:[]):number{
 if(!ex)return 0;
 if(entry.steps?.length)return entry.steps.reduce((n,s)=>n+s.duree_s,0);
 if(entry.intercalaire_de.length){
  const sides=entry.cote?1:ex.unilateral?2:1;let work=0;
  for(let i=0;i<entry.series;i++)work+=entry.cycle?entry.cycle.count*(entry.cycle.work_s+entry.cycle.rest_s):measureFor(ex,entry)==='duration'?(entry.durees_s?.[i]??entry.duree_s):measureFor(ex,entry)==='reps'?Math.max(10,entry.reps_max*5):measureFor(ex,entry)==='distance'?Math.max(20,(entry.distance_m??0)*10):30;
  return Math.round(work*sides);
 }
 const plan=model??({exercices:[entry]} as Model);
 return Math.round(compile(plan,{modeles:[plan],catalogue},false,-1,false).filter(t=>t.entry.ordre===entry.ordre).reduce((sum,t)=>sum+(t.kind==='set'?estimatedSeconds(t):t.kind==='rest'?t.seconds:0),0));
}
