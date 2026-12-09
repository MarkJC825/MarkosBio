export type PlateWellAssignment={well:string;sampleId?:string;label?:string;role?:string;concentration?:number|string;unit?:string;replicate?:number|string;compoundId?:string;compoundName?:string};
export function parse96WellMatrix(raw:string,plateWells:PlateWellAssignment[]):Array<{well:string;value:number;assignment:PlateWellAssignment}>;
