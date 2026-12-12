export type CifRow = Record<string,string>;
export type CifLoop = { columns:string[]; rows:CifRow[] };

function tokenizeCif(input:string):string[] {
  const out:string[]=[]; let i=0;
  while(i<input.length){
    if(input[i]==="#" || /\s/.test(input[i])){i++;continue;}
    if(input[i]===";" && (i===0 || input[i-1]==="\n")){
      i++; const end=input.indexOf("\n;",i); if(end<0)throw new Error("Unterminated mmCIF multiline value.");
      out.push(input.slice(i,end)); i=end+2; continue;
    }
    const q=input[i];
    if(q==="'" || q==='"'){
      i++; let value="";
      while(i<input.length){if(input[i]===q && (i+1===input.length || /\s/.test(input[i+1]))){i++;break;}value+=input[i++];}
      out.push(value);continue;
    }
    const start=i;while(i<input.length&&!/\s/.test(input[i]))i++;
    out.push(input.slice(start,i));
  }
  return out;
}
export function parseCifLoops(input:string):CifLoop[]{
  const t=tokenizeCif(input), loops:CifLoop[]=[];
  for(let i=0;i<t.length;){
    if(t[i]!=="loop_"){i++;continue;} i++;
    const columns:string[]=[];
    while(i<t.length&&t[i].startsWith("_"))columns.push(t[i++]);
    if(!columns.length)continue;
    const values:string[]=[];
    while(i<t.length&&t[i]!=="loop_"&&!t[i].startsWith("data_")&&!t[i].startsWith("save_")&&!t[i].startsWith("_"))values.push(t[i++]);
    if(values.length%columns.length!==0)throw new Error("Malformed mmCIF loop: value count does not match column count.");
    const rows:CifRow[]=[];
    for(let j=0;j<values.length;j+=columns.length){const row:CifRow={};columns.forEach((c,k)=>row[c]=values[j+k]);rows.push(row);}
    loops.push({columns,rows});
  }
  return loops;
}
function expandGroup(group:string):string[]{
  const ids:string[]=[];
  for(const part of group.split(",")){
    const range=part.match(/^(\d+)-(\d+)$/);
    if(range){const a=Number(range[1]),b=Number(range[2]);if(b<a||b-a>500)throw new Error("Invalid or excessive mmCIF operator range.");for(let n=a;n<=b;n++)ids.push(String(n));}
    else if(/^[A-Za-z0-9_.+-]+$/.test(part))ids.push(part);
    else throw new Error("Unsupported mmCIF operator expression.");
  }
  return ids;
}
export function expandOperatorExpression(expression:string):string[][]{
  const groups=[...expression.matchAll(/\(([^()]*)\)/g)].map(m=>m[1]);
  if(!groups.length)return [expandGroup(expression.replace(/[()]/g,""))];
  let products:string[][]=[[]];
  for(const group of groups){const ids=expandGroup(group);products=products.flatMap(p=>ids.map(id=>[...p,id]));}
  if(products.length>1000)throw new Error("Biological assembly operator expansion exceeds safety limit.");
  return products;
}
export type AssemblyOperator={id:string;matrix:number[][];vector:number[]};
export type AssemblyGeneration={assemblyId:string;asymIds:string[];operatorExpression:string};
export function readMmcifAssemblies(input:string){
  const loops=parseCifLoops(input), opRows=loops.find(l=>l.columns.some(c=>c.startsWith("_pdbx_struct_oper_list.")));
  const genRows=loops.find(l=>l.columns.some(c=>c.startsWith("_pdbx_struct_assembly_gen.")));
  const get=(r:CifRow,prefix:string,key:string)=>r[prefix+"."+key];
  const operators:AssemblyOperator[]=(opRows?.rows??[]).map(r=>({
    id:get(r,"_pdbx_struct_oper_list","id"),
    matrix:[[1,2,3].map(n=>Number(get(r,"_pdbx_struct_oper_list","matrix["+n+"]["+1+"]"))),[1,2,3].map(n=>Number(get(r,"_pdbx_struct_oper_list","matrix["+n+"]["+2+"]"))),[1,2,3].map(n=>Number(get(r,"_pdbx_struct_oper_list","matrix["+n+"]["+3+"]")))],
    vector:[1,2,3].map(n=>Number(get(r,"_pdbx_struct_oper_list","vector["+n+"]")))
  })).filter(o=>o.id&&o.matrix.flat().every(Number.isFinite)&&o.vector.every(Number.isFinite));
  const generations:AssemblyGeneration[]=(genRows?.rows??[]).map(r=>({
    assemblyId:get(r,"_pdbx_struct_assembly_gen","assembly_id"),
    asymIds:(get(r,"_pdbx_struct_assembly_gen","asym_id_list")??"").split(",").map(x=>x.trim()).filter(Boolean),
    operatorExpression:get(r,"_pdbx_struct_assembly_gen","oper_expression")??""
  })).filter(x=>x.assemblyId&&x.asymIds.length&&x.operatorExpression);
  return {operators,generations};
}

export type MmcifAssemblyGeometry = {
  format:"mmCIF"; selectedAssemblyId:string|null; availableAssemblyIds:string[];
  operatorCount:number; generatedChainInstanceCount:number; atomCount:number;
  minimumInterInstanceHeavyAtomDistanceAngstrom:number|null;
  interInstanceContactsBelow5Angstrom:number; severeClashPairsBelow2Angstrom:number;
  status:"audited"|"not_available"|"incomplete"; limitations:string[];
};
function compose(a:AssemblyOperator,b:AssemblyOperator):AssemblyOperator{
 const matrix=Array.from({length:3},(_,i)=>Array.from({length:3},(_,j)=>a.matrix[i].reduce((s,v,k)=>s+v*b.matrix[k][j],0)));
 const vector=Array.from({length:3},(_,i)=>a.matrix[i].reduce((s,v,k)=>s+v*b.vector[k],a.vector[i]));
 return {id:a.id+"x"+b.id,matrix,vector};
}
export function auditMmcifAssemblyGeometry(input:string,assemblyId?:string):MmcifAssemblyGeometry{
 const loops=parseCifLoops(input), parsed=readMmcifAssemblies(input);
 const atomLoop=loops.find(l=>l.columns.some(c=>c.startsWith("_atom_site.")));
 const available=[...new Set(parsed.generations.map(g=>g.assemblyId))];
 const generation=parsed.generations.find(g=>g.assemblyId===(assemblyId??available[0]));
 const base={format:"mmCIF" as const,selectedAssemblyId:generation?.assemblyId??null,availableAssemblyIds:available,operatorCount:parsed.operators.length,generatedChainInstanceCount:0,atomCount:0,minimumInterInstanceHeavyAtomDistanceAngstrom:null,interInstanceContactsBelow5Angstrom:0,severeClashPairsBelow2Angstrom:0};
 if(!generation||!atomLoop)return {...base,status:"not_available",limitations:["No matching _pdbx_struct_assembly_gen or _atom_site loop was found; no asymmetric-unit fallback was used."]};
 const get=(r:CifRow,k:string)=>r["_atom_site."+k];
 const atomRows=atomLoop.rows.map(r=>{
  const element=(get(r,"type_symbol")??"").toUpperCase(),chain=get(r,"label_asym_id")??"",x=Number(get(r,"Cartn_x")),y=Number(get(r,"Cartn_y")),z=Number(get(r,"Cartn_z"));
  return {element,chain,x,y,z};
 }).filter(a=>a.chain&&a.element!=="H"&&a.element!=="D"&&[a.x,a.y,a.z].every(Number.isFinite));
 const operatorMap=new Map(parsed.operators.map(o=>[o.id,o]));
 const instances:Array<{id:string;atoms:Array<{x:number;y:number;z:number}>}>=[];
 for(const ids of expandOperatorExpression(generation.operatorExpression)){
  let transform:AssemblyOperator={id:"identity",matrix:[[1,0,0],[0,1,0],[0,0,1]],vector:[0,0,0]};
  let valid=true;
  for(const id of ids){const op=operatorMap.get(id);if(!op){valid=false;break;}transform=compose(transform,op);}
  if(!valid)continue;
  for(const chain of generation.asymIds){
   const selected=atomRows.filter(a=>a.chain===chain);if(!selected.length)continue;
   instances.push({id:ids.join("x")+":"+chain,atoms:selected.map(a=>({x:transform.matrix[0].reduce((s,v,k)=>s+v*[a.x,a.y,a.z][k],transform.vector[0]),y:transform.matrix[1].reduce((s,v,k)=>s+v*[a.x,a.y,a.z][k],transform.vector[1]),z:transform.matrix[2].reduce((s,v,k)=>s+v*[a.x,a.y,a.z][k],transform.vector[2])}))});
  }
 }
 const grid=new Map<string,Array<{instance:string;x:number;y:number;z:number}>>();let min=Infinity,contacts=0,clashes=0;
 for(const instance of instances)for(const atom of instance.atoms){
  const ix=Math.floor(atom.x/5),iy=Math.floor(atom.y/5),iz=Math.floor(atom.z/5);
  for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++)for(let dz=-1;dz<=1;dz++){
   for(const other of grid.get((ix+dx)+":"+ (iy+dy)+":"+(iz+dz))??[]){if(other.instance===instance.id)continue;const d=Math.hypot(atom.x-other.x,atom.y-other.y,atom.z-other.z);if(d<min)min=d;if(d<5)contacts++;if(d<2)clashes++;}
  }
  const key=ix+":"+iy+":"+iz,items=grid.get(key)??[];items.push({instance:instance.id,...atom});grid.set(key,items);
 }
 return {...base,generatedChainInstanceCount:instances.length,atomCount:instances.reduce((n,x)=>n+x.atoms.length,0),minimumInterInstanceHeavyAtomDistanceAngstrom:Number.isFinite(min)?Number(min.toFixed(3)):null,interInstanceContactsBelow5Angstrom:contacts,severeClashPairsBelow2Angstrom:clashes,status:instances.length?"audited":"incomplete",limitations:["Assembly geometry uses the selected deposited mmCIF assembly-generation expression and atom_site coordinates.","Proximity counts are screening metrics, not a force-field energy calculation or biological validity determination."]};
}

export type LigandChemistryAudit = Array<{
 componentId:string; coordinateAtomCount:number; dictionaryAtomCount:number; dictionaryBondCount:number;
 missingDictionaryAtoms:string[]; unexpectedCoordinateAtoms:string[]; elementsConsistent:boolean;
 chemicalFormula:string|null; formalCharge:number|null; bondOrders:string[];
 status:"chemistry_consistent_with_dictionary"|"incomplete_dictionary_mapping"|"dictionary_unavailable";
}>;
export function auditMmcifLigandChemistry(input:string):LigandChemistryAudit{
 const loops=parseCifLoops(input);
 const atomSite=loops.find(l=>l.columns.includes("_atom_site.label_comp_id")&&l.columns.includes("_atom_site.label_atom_id"));
 const compAtoms=loops.find(l=>l.columns.includes("_chem_comp_atom.comp_id")&&l.columns.includes("_chem_comp_atom.atom_id"));
 const compBonds=loops.find(l=>l.columns.includes("_chem_comp_bond.comp_id")&&l.columns.includes("_chem_comp_bond.atom_id_1"));
 const chemComp=loops.find(l=>l.columns.includes("_chem_comp.id")&&l.columns.includes("_chem_comp.formula"));
 if(!atomSite||!compAtoms||!compBonds)return [];
 const coord=new Map<string,Map<string,string>>();
 for(const row of atomSite.rows){
  const comp=row["_atom_site.label_comp_id"],atom=row["_atom_site.label_atom_id"],element=(row["_atom_site.type_symbol"]??"").toUpperCase();
  if(!comp||!atom||["HOH","DOD","WAT"].includes(comp))continue;
  const group=coord.get(comp)??new Map<string,string>();group.set(atom,element);coord.set(comp,group);
 }
 const result:LigandChemistryAudit[]=[];
 for(const [componentId,observed] of coord){
  const dict=compAtoms.rows.filter(r=>r["_chem_comp_atom.comp_id"]===componentId);
  const bonds=compBonds.rows.filter(r=>r["_chem_comp_bond.comp_id"]===componentId);
  const expected=new Map(dict.map(r=>[r["_chem_comp_atom.atom_id"],(r["_chem_comp_atom.type_symbol"]??"").toUpperCase()]));
  const missing=[...expected.keys()].filter(a=>!observed.has(a));
  const unexpected=[...observed.keys()].filter(a=>!expected.has(a));
  const elementsConsistent=[...observed].every(([a,e])=>!expected.has(a)||!e||expected.get(a)===e);
  const metadata=chemComp?.rows.find(r=>r["_chem_comp.id"]===componentId);
  const charge=metadata?.["_chem_comp.pdbx_formal_charge"];
  result.push({componentId,coordinateAtomCount:observed.size,dictionaryAtomCount:dict.length,dictionaryBondCount:bonds.length,missingDictionaryAtoms:missing,unexpectedCoordinateAtoms:unexpected,elementsConsistent,chemicalFormula:metadata?.["_chem_comp.formula"]??null,formalCharge:charge&&charge!=="?"?Number(charge):null,bondOrders:[...new Set(bonds.map(r=>r["_chem_comp_bond.value_order"]).filter(Boolean))],status:!dict.length||!bonds.length?"dictionary_unavailable":missing.length||unexpected.length||!elementsConsistent?"incomplete_dictionary_mapping":"chemistry_consistent_with_dictionary"});
 }
 return result;
}
