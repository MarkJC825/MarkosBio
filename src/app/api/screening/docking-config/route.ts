import { NextResponse } from "next/server";
export const runtime="nodejs";
const finite=(v:unknown)=>typeof v==="number"&&Number.isFinite(v);
export async function POST(req:Request){
 let b:Record<string,unknown>;try{b=await req.json()}catch{return NextResponse.json({error:"Submit valid JSON."},{status:400})}
 const errors:string[]=[];
 const accession=typeof b.structureAccession==="string"?b.structureAccession.trim():"";
 const chain=typeof b.chain==="string"?b.chain.trim():"";
 const center=b.center, size=b.size;
 if(!accession)errors.push("Structure accession or internal structure ID is required.");
 if(!chain)errors.push("Select a chain identifier; use BLANK for an empty PDB chain ID.");
 if(!Array.isArray(center)||center.length!==3||!center.every(finite))errors.push("Grid centre must contain three finite coordinates in ångströms.");
 if(!Array.isArray(size)||size.length!==3||!size.every(finite))errors.push("Grid dimensions must contain three finite values in ångströms.");
 if(Array.isArray(size)&&size.length===3&&size.every(finite)&&size.some(v=>v<=0||v>126))errors.push("Each grid dimension must be greater than 0 and no greater than 126 Å.");
 const exhaustiveness=Number(b.exhaustiveness??8),numModes=Number(b.numModes??9),energyRange=Number(b.energyRange??3);
 if(!Number.isInteger(exhaustiveness)||exhaustiveness<1||exhaustiveness>512)errors.push("Exhaustiveness must be an integer from 1 to 512.");
 if(!Number.isInteger(numModes)||numModes<1||numModes>100)errors.push("Number of modes must be an integer from 1 to 100.");
 if(!Number.isInteger(energyRange)||energyRange<1||energyRange>20)errors.push("Energy range must be an integer from 1 to 20 kcal/mol.");
 const ligand=typeof b.ligandId==="string"?b.ligandId.trim():"";
 if(!ligand)errors.push("Ligand compound ID is required.");
 if(errors.length)return NextResponse.json({valid:false,errors},{status:422});
 const payload={schema:"markos-vina-config-v1",structureAccession:accession,chain,ligandId:ligand,center,size,exhaustiveness,numModes,energyRange,scoringFunction:"vina",createdAt:new Date().toISOString(),executionStatus:"configuration_only"};
 return NextResponse.json({valid:true,configuration:payload,limitations:["Configuration validation only. No protein preparation, ligand preparation, docking execution or binding-affinity prediction was performed.","Grid centre and dimensions must be justified from a reviewed binding site; do not infer them from this form.","Vina scores are approximate scoring-function outputs, not experimental binding affinities or evidence of biological activity."]});
}