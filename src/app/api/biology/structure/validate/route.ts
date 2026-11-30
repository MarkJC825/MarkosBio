import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
export const runtime="nodejs";
const num=(v:string)=>{const n=Number(v);return Number.isFinite(n)?n:null};
export async function POST(req:Request){
 let body:unknown;try{body=await req.json()}catch{return NextResponse.json({error:"Submit valid JSON."},{status:400})}
 const raw=typeof body==="object"&&body!==null&&"pdb" in body?String((body as {pdb:unknown}).pdb??""):"";
 if(!raw.trim())return NextResponse.json({error:"Paste PDB coordinate text."},{status:400});
 if(raw.length>8_000_000)return NextResponse.json({error:"PDB input exceeds 8 MB."},{status:413});
 const lines=raw.replace(/\r/g,"").split("\n");
 const atoms=new Map<string,{chain:string,residues:Set<string>,atoms:number,hetatm:number,altloc:number,occupancy:number[],bfactor:number[]}>();
 const errors:string[]=[];let atomRecords=0,hetatmRecords=0,invalidCoordinates=0,models=0,hasEnd=false;
 for(let i=0;i<lines.length;i++){
  const line=lines[i];const rec=line.slice(0,6).trim();
  if(rec==="MODEL"){models++;continue}if(rec==="END")hasEnd=true;
  if(rec!=="ATOM"&&rec!=="HETATM")continue;
  atomRecords++;if(rec==="HETATM")hetatmRecords++;
  if(line.length<54){invalidCoordinates++;continue}
  const atomName=line.slice(12,16).trim(),alt=line.slice(16,17).trim(),res=line.slice(17,20).trim(),chain=line.slice(21,22).trim()||"(blank)",seq=line.slice(22,27).trim();
  const x=num(line.slice(30,38)),y=num(line.slice(38,46)),z=num(line.slice(46,54));
  if(!atomName||!res||x===null||y===null||z===null){invalidCoordinates++;continue}
  const key=chain;let c=atoms.get(key);if(!c){c={chain, residues:new Set(),atoms:0,hetatm:0,altloc:0,occupancy:[],bfactor:[]};atoms.set(key,c)}
  c.residues.add(res+":"+seq);c.atoms++;if(rec==="HETATM")c.hetatm++;if(alt&&alt!=="A")c.altloc++;
  const occ=num(line.slice(54,60));if(occ!==null)c.occupancy.push(occ);
  const bf=num(line.slice(60,66));if(bf!==null)c.bfactor.push(bf);
 }
 if(atomRecords===0)return NextResponse.json({error:"No ATOM or HETATM coordinate records found. This validator expects legacy PDB fixed-column text, not mmCIF."},{status:422});
 const chainSummary=[...atoms.values()].map(c=>({chain:c.chain,atomRecords:c.atoms,heteroAtomRecords:c.hetatm,residueCount:c.residues.size,alternateLocationRecords:c.altloc,meanOccupancy:c.occupancy.length?Number((c.occupancy.reduce((a,b)=>a+b,0)/c.occupancy.length).toFixed(3)):null,meanBFactor:c.bfactor.length?Number((c.bfactor.reduce((a,b)=>a+b,0)/c.bfactor.length).toFixed(2)):null}));
 const warnings:string[]=[];if(invalidCoordinates)warnings.push(invalidCoordinates+" coordinate records could not be parsed.");if(!hasEnd)warnings.push("No END record found.");if(models>1)warnings.push("Multiple MODEL records detected; this summary combines all coordinate records.");if(hetatmRecords)warnings.push("HETATM records are counted but ligand, solvent and cofactor identities are not chemically classified.");if(chainSummary.some(c=>c.alternateLocationRecords>0))warnings.push("Alternate conformations are present; no conformer selection was performed.");
 return NextResponse.json({valid:invalidCoordinates===0,format:"PDB legacy fixed-column",sha256:createHash("sha256").update(raw).digest("hex"),lineCount:lines.length,atomRecords,hetatmRecords,chainCount:atoms.size,modelRecords:models,chains:chainSummary,warnings,limitations:["Basic syntactic and coordinate-record summary only.","Does not assess resolution, completeness, biological assembly, missing residues, clashes, protonation, ligand identity, or docking suitability.","Does not establish target identity or biological validity."],method:"pdb-fixed-column-summary-v1"});
}