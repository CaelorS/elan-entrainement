import type {ApproachSet,Entry} from './types.ts';
type Plan=Partial<Pick<Entry,'approche'|'approches'|'reps_min'|'reps_max'|'repos_s'|'approche_repos_s'>>;
/** Old plans retain their original prescription until edited. New plans store each set. */
export function defaultApproaches(entry:Plan):ApproachSet[]{
 const reps=Math.max(entry.reps_min??0,entry.reps_max??0)||5;
 const rest=entry.approche_repos_s??Math.round((entry.repos_s??0)/2);
 return [0,75,90].map((charge_pct,i)=>({charge_pct,repetitions:Math.max(1,Math.round(reps*[1,.6,.4][i])),repos_s:rest}));
}
export function approachSets(entry:Plan):ApproachSet[]{return entry.approche?(entry.approches??defaultApproaches(entry)):[]}
export function approachError(entry:Plan):string|null{
 const sets=entry.approches;
 if(sets===undefined)return null;
 if(!Array.isArray(sets)||sets.length>30||entry.approche&&!sets.length)return 'Ajoute au moins une série d’approche ou désactive les approches.';
 if(sets.some(s=>!Number.isFinite(s.charge_pct)||s.charge_pct<0||s.charge_pct>200||!Number.isInteger(s.repetitions)||s.repetitions<1||s.repetitions>10000||!Number.isInteger(s.repos_s)||s.repos_s<0||s.repos_s>86400))return 'Vérifie les approches : charge de 0 à 200 %, répétitions entières positives et repos positif ou nul.';
 return null;
}
