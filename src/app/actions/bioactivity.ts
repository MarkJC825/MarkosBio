"use server";

import { rankChEMBLBioactivityRecords } from "@/lib/simulation-engine";

export type BioactivityRecord = {
  source:"ChEMBL"|"PubChem BioAssay";
  sourceId:string; sourceUrl:string; compoundName:string; targetName:string; organism:string;
  endpoint:string; value:number|null; unit:string|null; relation:string; citation:string;
  assayChemblId?:string; assayType?:string; targetChemblId?:string; targetType?:string; assayClass?:string; assayClassLabel?:string; assayMatch?:boolean; assayRank?:number; matchScore?:number; recommendationGroup?:string; recommended?:boolean; selected?:boolean;
  evidence:{source:"ChEMBL"|"PubChem BioAssay";sourceId:string;sourceUrl:string;compoundName:string;targetName?:string;organism?:string;endpoint:string;value:number|null;unit:string|null;relation?:string;assayDescription?:string;citation?:string};
};
export type BioactivitySearchInput={query:string;inchiKey?:string;canonicalSmiles?:string;targetName?:string;geneSymbol?:string;organism?:string;experimentType?:string};
const timeout=()=>AbortSignal.timeout(15000);
function micromolar(value:number,unit:string|null):number|null{
 if(!Number.isFinite(value)||!unit)return null;
 const u=unit.toLowerCase().replace("µ","u").replace("μ","u").trim();
 if(u==="nm")return value/1000;if(u==="um"||u==="umol/l"||u==="micromolar")return value;
 if(u==="mm")return value*1000;if(u==="m")return value*1_000_000;return null;
}
async function chemblJson(url:string){
 const response=await fetch(url,{headers:{Accept:"application/json"},signal:timeout(),next:{revalidate:3600}});
 if(!response.ok)throw new Error("ChEMBL returned HTTP "+response.status);
 return response.json();
}
function normalizeText(value:string){return value.toLowerCase().replace(/[^a-z0-9]+/g," ").trim();}
function scoreRecord(targetName:string,geneSymbol:string,organism:string,record:{targetName:string;organism:string;citation:string;assayChemblId?:string}){
 const targets=[targetName,geneSymbol].map(normalizeText).filter(Boolean),recordTarget=normalizeText(record.targetName),org=normalizeText(organism),recordOrg=normalizeText(record.organism);
 let score=0;
 if(org&&recordOrg&&(recordOrg.includes(org)||org.includes(recordOrg)))score+=3;
 if(targets.some(target=>recordTarget&&(recordTarget.includes(target)||target.includes(recordTarget))))score+=2;
 if(record.citation||record.assayChemblId)score+=1;
 return score;
}
function median(values:number[]){const sorted=[...values].sort((a,b)=>a-b);const mid=Math.floor(sorted.length/2);return sorted.length%2?sorted[mid]:(sorted[mid-1]+sorted[mid])/2;}
export async function searchBioactivity(input:BioactivitySearchInput|string){
 const params:BioactivitySearchInput=typeof input==="string"?{query:input}:input;
 const q=String(params.query||"").trim().slice(0,160);
 const inchikey=String(params.inchiKey||"").trim().toUpperCase();
 const smiles=String(params.canonicalSmiles||"").trim();
 if(q.length<2&&!inchikey&&!smiles)return {ok:false as const,message:"Enter a compound name, ChEMBL ID or registered chemical structure.",records:[] as BioactivityRecord[],selectableCount:0,errors:[] as string[]};
 const records:BioactivityRecord[]=[];const errors:string[]=[];const moleculeMap=new Map<string,{name:string;parent:string}>();
 try{
  // Step 1a: exact structure identity takes precedence over names and construct labels.
  if(inchikey){
   try{const url="https://www.ebi.ac.uk/chembl/api/data/molecule.json?molecule_structures__standard_inchi_key="+encodeURIComponent(inchikey)+"&limit=5";
    const data=await chemblJson(url);for(const m of data.molecules||[]){const id=String(m.molecule_chembl_id||"");if(id)moleculeMap.set(id,{name:String(m.pref_name||q||id),parent:String(m.molecule_hierarchy?.parent_chembl_id||id)});}
   }catch(e){errors.push(e instanceof Error?e.message:"ChEMBL InChIKey resolution failed.");}
  }
  // Step 1b: canonical SMILES exact/structure lookup, then general free-text search.
  if(!moleculeMap.size&&smiles){
   try{const url="https://www.ebi.ac.uk/chembl/api/data/molecule.json?molecule_structures__canonical_smiles__flexmatch="+encodeURIComponent(smiles)+"&limit=5";
    const data=await chemblJson(url);for(const m of data.molecules||[]){const id=String(m.molecule_chembl_id||"");if(id)moleculeMap.set(id,{name:String(m.pref_name||q||id),parent:String(m.molecule_hierarchy?.parent_chembl_id||id)});}
   }catch(e){errors.push(e instanceof Error?e.message:"ChEMBL SMILES resolution failed.");}
  }
  if(!moleculeMap.size){
   const searchTerm=q||smiles;
   const data=await chemblJson("https://www.ebi.ac.uk/chembl/api/data/molecule/search.json?q="+encodeURIComponent(searchTerm)+"&limit=5");
   for(const m of data.molecules||[]){const id=String(m.molecule_chembl_id||"");if(id)moleculeMap.set(id,{name:String(m.pref_name||q||id),parent:String(m.molecule_hierarchy?.parent_chembl_id||id)});}
  }
  // Include parent records for salts and registered forms.
  for(const m of [...moleculeMap.entries()])if(m[1].parent&&m[1].parent!==m[0]&&!moleculeMap.has(m[1].parent))moleculeMap.set(m[1].parent,{name:m[1].name,parent:m[1].parent});
  // Step 2: exact, numeric potency records only. Target/organism are ranked locally, never hard-filtered.
  const seen=new Set<string>();
  for(const [moleculeId,molecule] of moleculeMap){
   const query=new URLSearchParams({molecule_chembl_id:moleculeId,standard_type__in:"IC50,EC50,Ki,Kd",standard_relation:"=",standard_value__isnull:"false",limit:"250",order_by:"standard_value"});
   const data=await chemblJson("https://www.ebi.ac.uk/chembl/api/data/activity.json?"+query.toString());
   const rawRows=(data.activities||[]) as Array<Record<string,unknown>>;
   const expectedAssay=String(params.experimentType||"")==="biochemical_assay"?"B":String(params.experimentType||"")==="cell_based_assay"?"F":"";
   const orderedRows=rawRows.filter(row=>!expectedAssay||String(row.assay_type||"").toUpperCase()===expectedAssay).sort((a,b)=>Number(a.standard_value)-Number(b.standard_value));
   for(const row of orderedRows){
    const endpoint=String(row.standard_type||"").toUpperCase(),relation=String(row.standard_relation||"");
    const raw=Number(row.standard_value),unit= row.standard_units?String(row.standard_units):null;
    const value=Number.isFinite(raw)?micromolar(raw,unit):null;
    if(!["IC50","EC50","KI","KD"].includes(endpoint)||relation!=="="||row.standard_value===null||row.standard_value===undefined||value===null||value<=0)continue;
    const sourceId=String(row.activity_id||"");if(!sourceId||seen.has(sourceId))continue;seen.add(sourceId);
    const evidence={source:"ChEMBL" as const,sourceId,sourceUrl:"https://www.ebi.ac.uk/chembl/explore/activities/"+sourceId,compoundName:molecule.name,targetName:String(row.target_pref_name||""),organism:String(row.target_organism||""),endpoint,value,unit:"µM",relation,assayDescription:String(row.assay_description||""),citation:String(row.document_doi||row.document_chembl_id||"")};
    const assayChemblId=String(row.assay_chembl_id||"");
    records.push({...evidence,assayChemblId,assayType:String(row.assay_type||""),targetChemblId:String(row.target_chembl_id||""),evidence});
   }
  }
 }catch(error){errors.push(error instanceof Error?error.message:"ChEMBL molecule/activity resolution failed.");}
 // PubChem remains a discovery-only fallback, never represented as numeric potency.
 if(!records.length&&q){
  try{const response=await fetch("https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/name/"+encodeURIComponent(q)+"/cids/JSON",{signal:timeout(),next:{revalidate:3600}});if(!response.ok)throw new Error("PubChem returned HTTP "+response.status);
   const data=await response.json();for(const cid of(data.IdentifierList?.CID||[]).slice(0,3)){const assays=await fetch("https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/cid/"+cid+"/aids/JSON",{signal:timeout(),next:{revalidate:3600}});if(!assays.ok)continue;const payload=await assays.json();for(const aid of(payload.InformationList?.Information?.[0]?.AID||[]).slice(0,20)){const evidence={source:"PubChem BioAssay" as const,sourceId:String(aid),sourceUrl:"https://pubchem.ncbi.nlm.nih.gov/bioassay/"+aid,compoundName:q,targetName:"",organism:"",endpoint:"BioAssay summary (no normalized potency value)",value:null,unit:null,relation:"",assayDescription:"PubChem AID reference; inspect the assay record for endpoint and numeric potency.",citation:String(cid)};records.push({...evidence,evidence});}}
  }catch(error){errors.push(error instanceof Error?error.message:"PubChem lookup failed.");}
 }
 // Step 3: soft relevance scoring and median-based representative record for the top group.
 const targetIds=[...new Set(records.map(record=>record.targetChemblId).filter((id): id is string => typeof id === "string" && id.length > 0))].slice(0,30);
 const targetTypes=new Map<string,string>();
 await Promise.all(targetIds.map(async targetId=>{try{
  const target=await chemblJson("https://www.ebi.ac.uk/chembl/api/data/target/"+encodeURIComponent(targetId)+".json");
  const targetType=String(target?.target_type ?? "");if(targetType)targetTypes.set(targetId,targetType);
 }catch(error){errors.push(error instanceof Error?error.message:"ChEMBL target metadata unavailable for "+targetId);}}));
 const assayRanked=rankChEMBLBioactivityRecords(records.map(record=>({...record,target_type:targetTypes.get(record.targetChemblId||"")||null,assay_type:record.assayType,standard_type:record.endpoint,standard_value:record.value})),String(params.experimentType||""));
 const assayById=new Map(assayRanked.map(item=>[String(item.record.sourceId),item]));
 const ranked=records.map(record=>{const assay=assayById.get(record.sourceId);return {...record,
  targetType:targetTypes.get(record.targetChemblId||"")||"",
  assayClass:assay?.assayClass||"general",assayClassLabel:assay?.assayClassLabel||"General Bioactivity Assay",
  assayMatch:assay?.assayMatch??true,assayRank:assay?.rank??1,defaultCvPercent:assay?.defaultCvPercent??(params.experimentType==="biochemical_assay"?3:params.experimentType==="cell_based_assay"?6:5),
  matchScore:scoreRecord(String(params.targetName||""),String(params.geneSymbol||""),String(params.organism||""),record)};});
 const exact=ranked.filter(r=>r.value!==null&&r.relation==="="&&["IC50","EC50","KI","KD"].includes(r.endpoint.toUpperCase()));
 const groups=new Map<string,typeof exact>();
 for(const record of exact){const key=normalizeText(record.targetName)+"|"+normalizeText(record.organism)+"|"+record.endpoint.toUpperCase();groups.set(key,[...(groups.get(key)||[]),record]);}
 const groupRank=[...groups.entries()].map(([key,items])=>{
  const assayItems=items.map(item=>ranked.find(record=>record.sourceId===item.sourceId)).filter(Boolean) as typeof ranked;
  const matched=assayItems.filter(item=>item.assayMatch);
  const selectedItems=matched.length?matched:assayItems;
  return {key,items:selectedItems,score:Math.max(...selectedItems.map(x=>x.matchScore||0)),assayMatch:matched.length>0,
    assayRank:Math.min(...selectedItems.map(x=>x.assayRank??1)),median:median(selectedItems.map(x=>Number(x.value)))};
 }).sort((a,b)=>Number(b.assayMatch)-Number(a.assayMatch)||a.assayRank-b.assayRank||b.score-a.score||b.items.length-a.items.length);
 const top=groupRank[0]&&groupRank[0].score>0?groupRank[0]:undefined;let recommendedId="";
 if(top){const priority=(endpoint:string)=>endpoint.toUpperCase()==="IC50"?0:endpoint.toUpperCase()==="KI"?1:endpoint.toUpperCase()==="EC50"?2:3;
  const candidates=[...top.items].sort((a,b)=>priority(a.endpoint)-priority(b.endpoint)||Math.abs(Number(a.value)-top.median)-Math.abs(Number(b.value)-top.median));
  recommendedId=candidates[0]?.sourceId||"";
 }
 const finalRecords=ranked.map(record=>({...record,recommended:!!recommendedId&&record.sourceId===recommendedId,selected:!!recommendedId&&record.sourceId===recommendedId})).sort((a,b)=>Number(!!b.recommended)-Number(!!a.recommended)||(b.matchScore||0)-(a.matchScore||0)||a.targetName.localeCompare(b.targetName)||a.organism.localeCompare(b.organism));
 const selectableCount=exact.length;
 return {ok:true as const,records:finalRecords,assayClassLabel:params.experimentType==="biochemical_assay"?"Biochemical Target Assay":params.experimentType==="cell_based_assay"?"Functional Cell/Organism Assay":"General Bioactivity Assay",defaultCvPercent:params.experimentType==="biochemical_assay"?3:params.experimentType==="cell_based_assay"?6:5,selectableCount,recommendedGroup:top?{targetName:top.items[0].targetName,organism:top.items[0].organism,score:top.score,medianPotencyMicroM:top.median,recordCount:top.items.length}:null,errors,retrievedAt:new Date().toISOString()};
}
