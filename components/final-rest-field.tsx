import type {Entry} from '../lib/types';
export function FinalRestField({entry,onChange}:{entry:Entry;onChange:(entry:Entry)=>void}){
 return <label>Repos après la dernière série<select value={entry.repos_apres_derniere_serie===undefined?'inherit':String(entry.repos_apres_derniere_serie)} onChange={e=>onChange({...entry,repos_apres_derniere_serie:e.target.value==='inherit'?undefined:e.target.value==='true'})}><option value="inherit">Réglage de la séance (non par défaut)</option><option value="true">Oui, même durée de repos</option><option value="false">Non</option></select></label>;
}
