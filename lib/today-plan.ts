import type {Model,Session} from './types';
import {localDate} from './engine.ts';

// Include every morning variant, including renamed and AI-created routines.
export function isMorningRoutine(model:Model){
 const name=(model.nom??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 return model.icon_id==='morning_routine'||/^bloc_(matin|lombaires|jambes_pieds|isometrique|mercredi)(?:_|$)/.test(model.id)||/\bmatin(?:al(?:e)?)?\b/.test(name);
}

/** Derive the suggestion from saved history, so it survives reloads and sync. */
export function todayPlan(models:Model[],sessions:Session[],date=new Date()){
 const day=localDate(date),weekday=date.getDay();
 const active=models.filter(m=>!m.archive&&!m.actif_au).sort((a,b)=>Number(isMorningRoutine(b))-Number(isMorningRoutine(a)));
 const completed=new Set(sessions.filter(s=>s.date===day&&s.statut==='terminee').map(s=>s.seance_id));
 const scheduled=active.filter(m=>m.jours.includes(weekday));
 // Preserve the programme's order within each priority group.
 const candidates=scheduled.length?scheduled:active;
 const remaining=candidates.filter(m=>!completed.has(m.id));
 return {scheduled,candidates,remaining,completed,next:remaining[0]};
}
