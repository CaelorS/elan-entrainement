import {ArrowDown,ArrowUp,Plus,Trash2} from 'lucide-react';
import type {ApproachSet,Entry} from '../lib/types';
import {approachSets,defaultApproaches} from '../lib/approaches';
import {EditableInput} from './editable-field';
import {DurationField} from './duration-field';
import './approach-fields.css';
export function ApproachFields({entry,onChange}:{entry:Entry;onChange:(entry:Entry)=>void}){
 const sets=approachSets(entry);
 const save=(approches:ApproachSet[])=>onChange({...entry,approche:approches.length>0,approches,approche_repos_s:undefined});
 const patch=(index:number,fields:Partial<ApproachSet>)=>save(sets.map((s,i)=>i===index?{...s,...fields}:s));
 const move=(index:number,delta:number)=>{const next=[...sets];[next[index],next[index+delta]]=[next[index+delta],next[index]];save(next)};
 return <fieldset className="approach-fields"><legend>Séries d’approche</legend>
 <label className="switch-row">Activer les approches<input type="checkbox" checked={entry.approche} onChange={e=>onChange({...entry,approche:e.target.checked,approches:entry.approches?.length?entry.approches:defaultApproaches(entry),approche_repos_s:undefined})}/></label>
 {entry.approche&&<><p className="subtle">Pourcentage de la charge de travail choisie au lancement. 0 % = barre vide ou sans charge.</p>
 {sets.map((s,i)=><div className="approach-set" key={i}><div className="approach-set-heading"><strong>Approche {i+1}</strong><div><button type="button" className="text-button" disabled={i===0} aria-label={'Monter l’approche '+(i+1)} onClick={()=>move(i,-1)}><ArrowUp size={18}/></button><button type="button" className="text-button" disabled={i===sets.length-1} aria-label={'Descendre l’approche '+(i+1)} onClick={()=>move(i,1)}><ArrowDown size={18}/></button><button type="button" className="text-button" aria-label={'Supprimer l’approche '+(i+1)} onClick={()=>save(sets.filter((_,n)=>n!==i))}><Trash2 size={18}/></button></div></div>
 <div className="approach-set-controls"><label>Charge (%)<EditableInput aria-label={'Charge en pourcentage, approche '+(i+1)} type="number" min={0} max={200} step="any" value={Number.isFinite(s.charge_pct)?s.charge_pct:''} onChange={e=>patch(i,{charge_pct:e.target.value===''?NaN:Number(e.target.value)})}/></label><label>Répétitions<EditableInput aria-label={'Répétitions, approche '+(i+1)} type="number" min={1} max={10000} step={1} value={Number.isFinite(s.repetitions)?s.repetitions:''} onChange={e=>patch(i,{repetitions:e.target.value===''?NaN:Number(e.target.value)})}/></label><label>Repos<DurationField label={'Repos après l’approche '+(i+1)} value={s.repos_s} onChange={repos_s=>patch(i,{repos_s})}/></label></div></div>)}
 <button type="button" className="secondary" disabled={sets.length>=30} onClick={()=>save([...sets,{...(sets.at(-1)??{charge_pct:50,repetitions:5,repos_s:60})}])}><Plus size={18}/> Ajouter une approche</button></>}
 </fieldset>;
}
