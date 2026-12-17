import type {WorkoutReduction} from './deload.ts';
import {explicitPauses} from './pause-slots.ts';
import {compile,workoutModel} from './engine.ts';
import {executionCoefficient,taskEstimate} from './workout-estimate.ts';
import type {Model,Program,Session} from './types.ts';
// Same day filtering, reductions and history-dependent routine as a real launch.
export function estimateSession(model:Model,program:Program,history:Session[]=[],reduced:WorkoutReduction=false,transition=5,now=Date.now()){
 const tasks=compile(workoutModel(explicitPauses(model,program.catalogue),history,now),program,reduced,new Date(now).getDay());
 const coefficient=executionCoefficient(history).value;
 return {tasks,...taskEstimate(tasks,transition,coefficient),coefficient};
}
