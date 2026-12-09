const ROWS="ABCDEFGH";
export type PlateWellAssignment={well:string;sampleId?:string;label?:string;role?:string;concentration?:number|string;unit?:string;replicate?:number|string;compoundId?:string;compoundName?:string};
export function parse96WellMatrix(raw:string,plateWells:PlateWellAssignment[]):Array<{well:string;value:number;assignment:PlateWellAssignment}>{
 let source=String(raw??"");if(source.charCodeAt(0)===65279)source=source.slice(1);
 const lines=source.split(String.fromCharCode(10)).map(x=>x.replace(String.fromCharCode(13),"").trim()).filter(x=>x.length>0);
 if(lines.length!==8)throw new Error("An 8 × 12 matrix must contain exactly eight non-empty rows (A–H).");
 const assignments=new Map((plateWells??[]).map(w=>[String(w.well??"").toUpperCase(),w]));
 const result:Array<{well:string;value:number;assignment:PlateWellAssignment}>=[];
 for(let r=0;r<8;r++){
  const line=lines[r],delimiter=line.includes(String.fromCharCode(9))?String.fromCharCode(9):",";
  let cells=line.split(delimiter).map(x=>x.trim());
  if(cells.length===13&&cells[0].toUpperCase()===ROWS[r])cells=cells.slice(1);
  if(cells.length!==12)throw new Error("Matrix row "+ROWS[r]+" must contain 12 values.");
  for(let col=0;col<12;col++){
   const rawValue=cells[col];if(rawValue==="")continue;
   const value=Number(rawValue);if(!Number.isFinite(value))throw new Error("Cell "+ROWS[r]+(col+1)+" is not numeric.");
   const well=ROWS[r]+(col+1),assignment=assignments.get(well);
   if(!assignment)throw new Error("Cell "+well+" has no saved well assignment.");
   result.push({well,value,assignment});
  }
 }
 if(!result.length)throw new Error("The 8 × 12 matrix contains no numeric measured values.");
 return result;
}