import {hasFinalRest} from '../lib/final-rest.ts';
import {approachSets,approachError} from '../lib/approaches.ts';
import {duration,exerciseFormatSchema,editableFormat,exerciseFormatsReference,finalRest,approachesSchema,storedApproaches} from './exercise-formats.ts';
import {workoutIcons,inferWorkoutIcon} from '../lib/workout-icons.ts';
import {z} from 'zod';
export const id=z.string().min(1).max(100).regex(/^[\w.-]+$/).describe('Identifiant stable ; réutiliser pour modifier, nouveau pour créer.');
const text=z.string().max(5000);
export {duration};
const positiveDuration=duration.refine(v=>v>0,'La durée doit être positive');
const days=z.array(z.number().int().min(0).max(6)).max(7).refine(v=>new Set(v).size===v.length,'Jours dupliqués');
const date=z.union([z.literal(''),z.iso.date()]);
export const exerciseSchema=z.object({
 parametres_defaut:exerciseFormatSchema.nullable().optional().describe('Format et cibles proposés aux futurs ajouts de cet exercice ; omis = conserver, null = effacer. Ne modifie pas les séances existantes.'),
 id,nom:z.string().trim().min(1).max(200).describe('Noms d’exercices concis, idéalement quatre mots maximum. Ne jamais intégrer de poids chiffré dans le nom (ex. « Squat lesté », pas « Squat 4 kg ») ; renseigner la charge dans reference_kg et le matériel dans type_charge. Garder le mouvement et sa variante identifiables.'),
 categorie:z.string().max(100).default('force').describe('Catégorie libre ; force et echauffement pilotent le moteur.'),
 type_charge:z.enum(['aucune','barre','halteres','machine','poulie','elastique','poids_corps','poids_du_corps']).default('aucune').describe('Matériel ; poids_du_corps est un alias de poids_corps.').transform(v=>v==='poids_du_corps'?'poids_corps':v),
 unilateral:z.boolean().default(false).describe('Un côté puis l’autre.'),
 increment_kg:z.number().min(0).max(100).default(1).describe('Incrément en kg conservé dans la fiche ; actuellement le moteur choisit son pas selon l’identifiant de l’exercice.'),
 consigne:text.default('').describe('Description technique du mouvement.'),
 vigilance:text.default('').describe('Point à surveiller.'),objectif:text.default('').describe('Objectif de cet exercice.'),
 media:z.union([z.literal(''),z.url().refine(v=>v.startsWith('https://'))]).default('').describe('URL HTTPS de l’image/vidéo, ou vide.'),
 reference_kg:z.number().min(0).max(2000).nullable().optional().describe('Charge de référence en kg ; null efface la référence. Date mise à jour automatiquement.'),
 intercalaire:z.boolean().default(false).describe('Exercice proposé pendant les repos.'),
 audio_nom:z.string().max(500).optional().describe('Nom du fichier audio hérité (ex. squat.m4a), conservé même si le lecteur utilise la synthèse vocale.'),
 statut:z.string().max(100).optional().describe('Statut de catalogue, généralement actif. Aucun effet de suspension de compte.')
}).strict();
export const entrySchema=z.object({
 repos_apres_derniere_serie:finalRest.nullable().describe('Dérogation pour cet exercice : true ajoute le repos final, false le retire, null rétablit le réglage de séance ; omis conserve.'),
 cote:z.enum(['gauche','droite','bilateral']).nullable().optional().describe('Côté imposé pour cette occurrence ; omis ou null = utiliser le réglage unilatéral de la fiche.'),
 consigne:text.nullable().optional().describe('Consigne propre à cette occurrence ; null = consigne du catalogue.'),
 echauffement:z.boolean().optional().describe('Exécution comme échauffement, sans charge ni progression.'),
 exercice_id:id,ordre:z.number().int().min(1).max(10000).optional().describe('Ordre stable et unique ; omis = position dans la liste, à partir de 1. Les liens intercalaires utilisent cet ordre.'),
 series:z.number().int().min(1).max(100).describe('Séries ou passages.'),
 repetitions:z.number().int().min(0).max(10000).default(0).describe('Nombre fixe de répétitions par série et par côté ; positif pour mesure=reps.'),
 mesure:z.enum(['reps','duration','distance','execution']).describe('Répétitions, chronométré, mètres ou exécution libre.'),
 duree:duration.prefault('00:00').describe('Durée par série/côté.'),
 repos:duration.prefault('00:00').describe('Repos des séries ; forcé à 00:00 pour un intercalaire.'),
 repos_approche:duration.nullable().optional().describe('Repos hérité commun ; ignoré lorsque approches est renseigné. null = moitié du repos standard.'),
 distance_m:z.number().min(0).max(100000).nullable().optional().describe('Distance par passage en mètres ; null efface.'),
 approche:z.boolean().optional().describe('Active ou désactive les approches. Omission : conserver, ou activer si une liste non vide est fournie.'),
 approches:approachesSchema.optional(),
 intercalaire_de:z.array(z.number().int().min(1).max(10000)).max(100).default([]).describe('Ordres des exercices principaux dont les repos accueillent cette entrée.'),
 note:text.default('').describe('Note propre à cette séance.'),format:text.optional().describe('Texte de format libre hérité ; ne remplace pas les paramètres chiffrés.'),
 jours:days.nullable().optional().describe('0 dimanche à 6 samedi ; null = tous les jours, [] = aucun jour. Filtre propre à cette entrée.'),
 angle_deg:z.number().min(0).max(180).nullable().optional().describe('Angle en degrés ; affichage actuellement réservé au squat isométrique.'),
 durees:z.array(positiveDuration).min(1).max(100).nullable().optional().describe('Une durée MM:SS par série ; null efface.'),
 pause:z.object({approche:z.boolean().describe('Pause après une série d’approche si true, de travail sinon.'),index:z.number().int().min(1).max(100).describe('Numéro de série à partir de 1, au maximum égal au nombre de séries si repos_apres_derniere_serie est actif, sinon strictement inférieur. Plusieurs intercalaires peuvent partager une pause, dans leur ordre.')}).strict().nullable().optional().describe('Placement précis dans la pause d’un seul parent, avec pauses_explicites=true ; null efface.')
}).strict();
export const sessionSchema=z.object({
 repos_apres_derniere_serie:finalRest,
 id,icon_id:z.enum(workoutIcons.map(icon=>icon.id) as [string,...string[]]).optional().describe('Illustration : identifiant de elan_list_workout_icons. Omission : conserver le choix existant, sinon attribution automatique.'),nom:z.string().trim().min(1).max(200).describe('Titre de la séance.'),sous_titre:z.string().max(300).default('').describe('Sous-titre.'),
 jours:days.default([]).describe('0 dimanche, 1 lundi … 6 samedi ; [] = à la carte.'),
 duree_estimee:duration.prefault('00:00').describe('Champ hérité de compatibilité. Le serveur et l’application recalculent la durée à partir des exercices ; cette valeur ne remplace pas le calcul.'),
 pauses_explicites:z.boolean().optional().describe('Placement précis des intercalaires via pause ; sinon placement automatique.'),
 archive:z.boolean().optional().describe('Archivée si true ; conservée si omis lors d’une modification.'),
 actif_du:date.optional().describe('Début de validité YYYY-MM-DD, vide = sans borne ; création : date du jour.'),
 actif_au:date.optional().describe('Fin de validité YYYY-MM-DD, vide = sans borne.'),
 exercices:z.array(entrySchema).min(1).max(100).describe('Liste complète des entrées ; remplace la liste précédente.')
}).strict();
type Json=Record<string,any>;
export const fieldMap={
 exercise:{parametres_defaut:'parametres_defaut',id:'id',nom:'nom',categorie:'categorie',type_charge:'type_charge',unilateral:'unilateral',increment_kg:'increment_kg',consigne:'consigne',vigilance:'vigilance',objectif:'objectif',media:'media',reference_kg:'reference_kg',intercalaire:'intercalaire',audio_nom:'audio_nom',statut:'statut'},
 session:{repos_apres_derniere_serie:'repos_apres_derniere_serie',id:'id',icon_id:'icon_id',nom:'nom',sous_titre:'sous_titre',jours:'jours',duree_estimee:'duree_min',pauses_explicites:'pauses_explicites',archive:'archive',actif_du:'actif_du',actif_au:'actif_au',exercices:'exercices'},
 entry:{repos_apres_derniere_serie:'repos_apres_derniere_serie',exercice_id:'exercice_id',ordre:'ordre',series:'series',repetitions:'reps_max',mesure:'mesure',duree:'duree_s',repos:'repos_s',repos_approche:'approche_repos_s',distance_m:'distance_m',approche:'approche',approches:'approches',intercalaire_de:'intercalaire_de',note:'note',format:'format',jours:'jours',angle_deg:'angle_deg',durees:'durees_s',cote:'cote',consigne:'consigne',echauffement:'echauffement',pause:'pause'},
 pause:{approche:'approche',index:'index'}
};
export const managedFields={exercise:{reference_at:'Date technique de la charge de référence, millisecondes Unix ; automatique.',revision:'Révision technique automatique.'},session:{version:'Version interne automatique, non présentée à l’utilisateur.'},entry:{revision:'Révision technique automatique.',duree_totale_s:'Total calculé pour la présentation, jamais une consigne de durée.',repos_total_s:'Total calculé des repos pour la présentation.'}};
export function parameterReference(){return {version:'1.9.1',exercise_formats:exerciseFormatsReference,format_settings:z.toJSONSchema(exerciseFormatSchema,{io:'input'}),workout_icons:workoutIcons,duration_format:'MM:SS',exercise:z.toJSONSchema(exerciseSchema,{io:'input'}),session:z.toJSONSchema(sessionSchema,{io:'input'}),storage_mapping:fieldMap,read_only:managedFields,semantics:['Estimation : 5 s par répétition (minimum 10 s par série), durée prescrite, 10 s par mètre (minimum 20 s), ou 30 s en exécution libre. Approches, côtés, préparations et validations automatiques sont inclus. Les intercalaires partagent le repos : pas de double comptage. Le MCP expose la base non personnalisée pour tous les jours, avec préparation de 5 s ; l’application applique les filtres du jour et les réglages personnels.','Le coefficient personnel A est la moyenne des ratios durée active / base initiale sur les 10 dernières séances éligibles, ou 1 sans mesure. Pour les nouvelles mesures, séances abandonnées ou incomplètes exclues et pauses manuelles déduites. Le bootstrap historique utilise les versions de programme conservées et les séries effectivement enregistrées, même partielles ; les pauses anciennes inconnues ne sont pas déduites et la provenance historique est explicite. La moyenne brute inférieure à 0,3 ou supérieure à 2 est remplacée par 1 ; sinon elle est bornée entre 0,5 et 1,5. Ces règles portent sur la moyenne, pas séparément sur chaque ratio. Le coefficient ne modifie jamais les consignes ni les minuteurs. Les durées fixes constituent un plancher.','Les approches sont personnalisables avec approches : liste ordonnée de {charge_pct, repetitions, repos (MM:SS)}. La charge cible suit la charge de travail sélectionnée au lancement, avec arrondi matériel. 0 % = barre vide ou sans charge. Une pause existe après chaque approche avec repos positif, y compris avant la première série de travail. [] désactive ; omis conserve. Pour retirer une approche qui accueille un intercalaire, replacer celui-ci dans une pause valide dans la même modification.','Les répétitions ont une cible unique : repetitions. Les anciennes fourchettes sont converties à leur valeur la plus haute. Ne pas envoyer reps_min ou reps_max.','Par défaut aucun repos après la dernière série. repos_apres_derniere_serie=true sur une séance active ce repos pour ses exercices ; une valeur sur une entrée prime sur la séance. Durée = repos. Les intercalaires n’ajoutent pas de repos. La pause finale peut accueillir des intercalaires. Plusieurs intercalaires peuvent partager une pause ; leur durée cumulée inclut les côtés et les séries.','Pour changer de format, utiliser elan_set_exercise_format avec target=session (session_id + ordre + exercice_id) ou target=defaults (exercice_id). settings.type choisit reps, duration, distance, execution. La commande nettoie les anciens paramètres incompatibles et conserve le placement et les jours.','parametres_defaut dans elan_save_exercise configure uniquement les futurs ajouts ; les séances existantes gardent leurs paramètres. Le champ format des entrées est un ancien texte libre : ce n’est pas le sélecteur de format.','Lire editable_session/ editable_exercises avant une modification complète. Les champs facultatifs omis sont conservés pour une entrée identifiée par ordre et exercice_id. Utiliser null pour effacer les paramètres facultatifs qui l’acceptent.','Les paramètres standard avec valeur par défaut sont remplacés ; la liste exercices est complète, les entrées absentes sont retirées.','Les champs techniques sont consultables dans les résultats bruts ; ils ne sont pas acceptés en écriture. Les entraînements réalisés et leurs mesures ne font pas partie de la programmation.']}}
export function fmt(seconds:number){const n=Math.max(0,Math.round(seconds));return `${Math.floor(n/60).toString().padStart(2,'0')}:${(n%60).toString().padStart(2,'0')}`}
export function editableExercise(e:Json){return Object.fromEntries(Object.keys(fieldMap.exercise).filter(k=>e[k]!==undefined).map(k=>[k,k==='parametres_defaut'?editableFormat(e[k]):e[k]]))}
export function editableSession(m:Json){
 const out:Json={};for(const [key,stored] of Object.entries(fieldMap.session)){if(m[stored]!==undefined)out[key]=m[stored]}
 out.duree_estimee=fmt((m.duree_min??0)*60);
 out.exercices=m.exercices.map((e:Json)=>{const x:Json={};for(const [key,stored] of Object.entries(fieldMap.entry)){if(e[stored]!==undefined)x[key]=e[stored]}
 x.mesure=e.mesure??(e.exercice_id==='marche_escargot'?'distance':e.duree_s>0?'duration':e.reps_max>0?'reps':'execution');
 x.approches=(e.approches??approachSets(e)).map(({repos_s,...a}:any)=>({...a,repos:fmt(repos_s)}));
 x.repetitions=Math.max(e.reps_min??0,e.reps_max??0);
 x.duree=fmt(e.duree_s??0);x.repos=fmt(e.repos_s??0);
 if(e.approche_repos_s!==undefined)x.repos_approche=fmt(e.approche_repos_s);
 if(e.durees_s)x.durees=e.durees_s.map(fmt);
 if(x.mesure==='distance'&&x.distance_m===undefined)x.distance_m=e.exercice_id==='marche_escargot'?2:0;
 return x});return out;
}
export function sessionModel(input:z.output<typeof sessionSchema>,previous?:Json){
 const m:Json={...previous,...input,duree_min:input.duree_estimee/60,version:(previous?.version??0)+1,actif_du:input.actif_du??previous?.actif_du??new Date().toISOString().slice(0,10),actif_au:input.actif_au??previous?.actif_au??'',archive:input.archive??previous?.archive??false};delete m.duree_estimee;
 m.exercices=input.exercices.map((e,i)=>{const order=e.ordre??i+1;const old=previous?.exercices.find((x:Json)=>x.ordre===order&&x.exercice_id===e.exercice_id);const out:Json={...old};
 for(const [key,stored] of Object.entries(fieldMap.entry)){const v=(e as Json)[key];if(v!==undefined){if(v===null)delete out[stored];else out[stored]=v}}
 if(e.approches!==undefined)out.approches=storedApproaches(e.approches);out.approche=e.approche??(e.approches!==undefined?e.approches.length>0:old?.approche??false);out.reps_min=out.reps_max=e.repetitions;delete out.cycle;delete out.steps;out.ordre=order;out.format??='';out.revision=(old?.revision??0)+1;delete out.duree_totale_s;delete out.repos_total_s;
 if(out.intercalaire_de.length)out.repos_s=0;
 return out});m.icon_id=input.icon_id??previous?.icon_id??inferWorkoutIcon(m);return m;
}
export function validateModel(m:Json,catalogue:Json[]){
 const ids=new Set(catalogue.map(e=>e.id));const orders=new Map<number,Json>();
 if(m.actif_du&&m.actif_au&&m.actif_du>m.actif_au)throw Error('actif_au doit suivre actif_du.');
 for(const e of m.exercices){if(orders.has(e.ordre))throw Error('Chaque ordre doit être unique.');orders.set(e.ordre,e)}
 for(const e of m.exercices){
 if(!ids.has(e.exercice_id))throw Error('Exercice inconnu : '+e.exercice_id);
 const approaches=approachError(e);if(approaches)throw Error(approaches);
 if(e.approche&&(e.mesure!=='reps'||e.intercalaire_de.length))throw Error('Les approches nécessitent un exercice principal au format reps.');
 if(e.reps_max!==e.reps_min||e.mesure==='reps'&&(!Number.isInteger(e.reps_max)||e.reps_max<=0))throw Error('Indique un nombre entier positif de répétitions.');
 if(e.mesure==='duration'&&e.duree_s<=0&&!e.durees_s?.length)throw Error('Indique une durée positive.');
 if(e.mesure==='distance'&&!(e.distance_m>0))throw Error('Indique une distance positive.');
 if(e.durees_s&&e.mesure!=='duration')throw Error('durees nécessite mesure=duration.');
 if(e.durees_s&&e.durees_s.length!==e.series)throw Error('durees doit contenir une durée par série.');
 for(const p of e.intercalaire_de){const parent=orders.get(p);if(!parent||parent===e||parent.intercalaire_de.length)throw Error('Intercalaire invalide : utiliser l’ordre d’un exercice principal.');}
 if(e.pause){if(!m.pauses_explicites||e.intercalaire_de.length!==1)throw Error('pause nécessite pauses_explicites=true et un seul parent.');const p=orders.get(e.intercalaire_de[0])!;
 if(e.pause.approche&&(!p.approche||e.pause.index>approachSets(p).length)||!e.pause.approche&&e.pause.index>p.series-(hasFinalRest(p as any,m as any)?0:1))throw Error('Cette pause n’existe pas dans les séries du parent.');
 if((e.pause.approche?(approachSets(p)[e.pause.index-1]?.repos_s??0):p.repos_s)<=0)throw Error('La pause choisie a une durée nulle.');
 }else if(m.pauses_explicites&&e.intercalaire_de.length)throw Error('Indique pause pour placer cet intercalaire dans les pauses explicites.');
 }
}
