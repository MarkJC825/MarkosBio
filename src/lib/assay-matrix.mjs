const ROWS="ABCDEFGH";
export function parse96WellMatrix(raw,plateWells){
 const lines=String(raw??"").replace(/^\\uFEFF/,"").trim().split(/\\r?\\n/).filter(line=>line.trim());
 if(lines.length!==8)throw new Error("An 8 × 12 matrix must contain exactly eight non-empty rows (A–H).");
 const assignments=new Map((plateWells??[]).map(w=>[String(w.well??"").toUpperCase(),w]));
 const result=[];
 for(let r=0;r<8;r++){
  const line=lines[r].trim();
  const delimiter=line.includes("\\t")?"\\t":",";
  let cells=line.split(delimiter).map(x=>x.trim());
  if(cells.length===13&&cells[0].toUpperCase()===ROWS[r])cells=cells.slice(1);
  if(cells.length!==12)throw new Error("Matrix row "+ROWS[r]+" must contain 12 values"+(cells.length===13?" or a row label followed by 12 values.":"."));
  for(let c=0;c<12;c++){
   const rawValue=cells[c];
   if(rawValue==="")continue;
   const value=Number(rawValue);
   if(!Number.isFinite(value))throw new Error("Cell "+ROWS[r]+(c+1)+" is not a numeric measured response.");
   const well=ROWS[r]+(c+1),assignment=assignments.get(well);
   if(!assignment)throw new Error("Cell "+well+" contains a value but has no saved well assignment. Save the plate layout before importing.");
   result.push({well,value,assignment});
  }
 }
 if(!result.length)throw new Error("The 8 × 12 matrix contains no numeric measured values.");
 return result;
}
