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
