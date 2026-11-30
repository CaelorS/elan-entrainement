import type {Entry,Model} from './types.ts';
export const hasFinalRest=(entry:Entry,model?:Model)=>!entry.intercalaire_de.length&&(entry.repos_apres_derniere_serie??model?.repos_apres_derniere_serie??false);
