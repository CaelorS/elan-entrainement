import type {Run,Task} from './types';
import {measureFor,distanceFor} from './activity.ts';
// Repetition timing is an estimate only; recorded effort durations stay unchanged.
export function remainingWorkoutSeconds(run:Run,now=Date.now()){
 if(run.phase==='BILAN')return 0;
 const at=run.pausedAt??now,transition=run.transitionSeconds??5;
 const effort=(t:Task)=>measureFor(t.ex,t.entry)==='duration'?t.seconds:measureFor(t.ex,t.entry)==='reps'?Math.max(10,t.reps*3):measureFor(t.ex,t.entry)==='distance'?Math.max(20,distanceFor(t.ex,t.entry)*10):30;
 const duration=(t:Task)=>t.kind==='rest'?Math.max(t.seconds,(t.fillers??[]).reduce((s,f)=>s+effort(f),0)):t.kind==='review'?8:effort(t)+transition;
 const task=run.tasks[run.cursor];if(!task)return 0;
 let current=0;
 if(run.phase==='REST'){
  const fillers=(task.fillers??[]).slice(run.fillerIndex);
  const work=fillers.reduce((s,f,i)=>s+(i===0&&run.fillerDeadline?Math.max(0,(run.fillerDeadline-at)/1000):effort(f)),0);
  current=Math.max(0,((run.deadline??at)-at)/1000,work);
 }else if(run.phase==='EXECUTION')current=run.deadline?Math.max(0,(run.deadline-at)/1000):Math.max(0,effort(task)-(at-(run.executionAt??run.phaseAt))/1000);
 else if(run.phase==='COUNTDOWN')current=Math.max(0,((run.deadline??at)-at)/1000)+effort(task);
 else if(run.phase==='CHARGE'||run.phase==='READY')current=effort(task)+transition;
 else current=Math.max(0,((run.deadline??at)-at)/1000);
 let future=run.tasks.slice(run.cursor+1).reduce((s,t)=>s+duration(t),0);
 // The recovery already ticks while a repetition set is being confirmed.
 if(run.phase==='VALIDATION'&&run.restDeadline&&run.tasks[run.cursor+1]?.kind==='rest')future-=Math.min(run.tasks[run.cursor+1].seconds,Math.max(0,(at-run.phaseAt)/1000));
 return Math.ceil(current+future);
}
