import {estimatedSeconds} from './activity.ts';
import {hasFinalRest} from './final-rest.ts';
import type {Model,Task} from './types.ts';

export type WorkoutReduction=boolean|'deload';

// Work on the fully scheduled run so every removed pause still has its inserts.
export function deloadTasks(tasks:Task[],model:Model):Task[]{
 const kept:Task[]=[],pending:Task[][]=[];
 const duration=(group:Task[])=>group.reduce((sum,t)=>sum+estimatedSeconds(t),0);
 for(const task of tasks){
  let next=task;
  if(!task.approach&&!task.warmup&&task.ex.categorie==='force'){
   const series=Math.ceil(task.entry.series/2);
   const entry={...task.entry,series,durees_s:task.entry.durees_s?.slice(0,series)};
   if(task.kind==='set'&&task.index>series)continue;
   if(task.kind==='rest'&&(task.index>series||task.index===series&&!hasFinalRest(entry,model))){
    // Both sides and all sets of one insert move as a unit.
    const groups=new Map<number,Task[]>();
    for(const filler of task.fillers??[]){
     const order=filler.entry.ordre;
     if(!groups.has(order))groups.set(order,[]);
     groups.get(order)!.push(filler);
    }
    pending.push(...groups.values());
    continue;
   }
   next={...task,entry,index:task.kind==='review'?series:task.index};
  }
  if(next.kind==='rest'&&pending.length){
   const fillers=[...(next.fillers??[])];
   let free=next.seconds-duration(fillers);
   for(let i=0;i<pending.length;){
    const group=pending[i],seconds=duration(group);
    if(seconds>free){i++;continue}
    fillers.push(...group);
    free-=seconds;
    pending.splice(i,1);
   }
   next={...next,fillers};
  }
  kept.push(next);
 }
 // Standalone guided sets keep the original insert identity for the log.
 return kept.concat(pending.flat());
}
