"use server";

export type BioactivityRecord = {
  source:"ChEMBL"|"PubChem BioAssay";
  sourceId:string;
  sourceUrl:string;
  compoundName:string;
  targetName:string;
  organism:string;
  endpoint:string;
  value:number|null;
  unit:string|null;
  relation:string;
  citation:string;
  selected?:boolean;
  evidence:{
    source:"ChEMBL"|"PubChem BioAssay";
    sourceId:string;
    sourceUrl:string;
    compoundName:string;
    targetName?:string;
    organism?:string;
    endpoint:string;
    value:number|null;
    unit:string|null;
    relation?:string;
    assayDescription?:string;
    citation?:string;
  };
};
const timeout=()=>AbortSignal.timeout(12000);
function micromolar(value:number,unit:string|null):number|null{
  if(!Number.isFinite(value)||!unit)return null;
  const u=unit.toLowerCase().replace("µ","u").replace("μ","u").trim();
  if(u==="nm")return value/1000;
  if(u==="um"||u==="umol/l"||u==="micromolar")return value;
  if(u==="mm")return value*1000;
  if(u==="m")return value*1_000_000;
  return null;
}
export async function searchBioactivity(query:string){
  const q=String(query||"").trim().slice(0,120);
  if(q.length<2)return {ok:false as const,message:"Enter at least two characters.",records:[] as BioactivityRecord[],selectableCount:0,errors:[] as string[]};
  const records:BioactivityRecord[]=[];
  const errors:string[]=[];
  let chemblMatched=false;
  try{
    const response=await fetch("https://www.ebi.ac.uk/chembl/api/data/molecule/search.json?q="+encodeURIComponent(q)+"&limit=5",{headers:{Accept:"application/json"},signal:timeout(),next:{revalidate:3600}});
    if(!response.ok)throw new Error("ChEMBL returned HTTP "+response.status);
    const data=await response.json();
    for(const molecule of (data.molecules||[]).slice(0,5)){
      const id=String(molecule.molecule_chembl_id||"");if(!id)continue;
      const params=new URLSearchParams({molecule_chembl_id:id,standard_type__in:"IC50,EC50,Ki,Kd",standard_relation:"=",standard_value__isnull:"false",limit:"100",order_by:"-pchembl_value"});
      const activity=await fetch("https://www.ebi.ac.uk/chembl/api/data/activity.json?"+params.toString(),{headers:{Accept:"application/json"},signal:timeout(),next:{revalidate:3600}});
      if(!activity.ok){errors.push("ChEMBL activity lookup failed for "+id+" (HTTP "+activity.status+").");continue;}
      const payload=await activity.json();
      for(const row of (payload.activities||[])){
        const endpoint=String(row.standard_type||"").toUpperCase();
        const relation=String(row.standard_relation||"");
        const raw=Number(row.standard_value);
        const originalUnit=row.standard_units?String(row.standard_units):null;
        const value=Number.isFinite(raw)?micromolar(raw,originalUnit):null;
        if(!["IC50","EC50","KI","KD"].includes(endpoint)||relation!=="="||row.standard_value===null||row.standard_value===undefined||value===null||value<=0)continue;
        chemblMatched=true;
        const evidence={source:"ChEMBL" as const,sourceId:String(row.activity_id),sourceUrl:"https://www.ebi.ac.uk/chembl/explore/activities/"+row.activity_id,compoundName:String(molecule.pref_name||q),targetName:String(row.target_pref_name||""),organism:String(row.target_organism||""),endpoint,value,unit:"µM",relation,assayDescription:String(row.assay_description||""),citation:String(row.document_chembl_id||"")};
        records.push({...evidence,evidence});
      }
    }
  }catch(error){errors.push(error instanceof Error?error.message:"ChEMBL lookup failed");}
  // PubChem summaries are a discovery fallback only. They are not selectable
  // potency evidence because they do not provide a normalized exact numeric endpoint.
  if(!chemblMatched){
    try{
      const response=await fetch("https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/name/"+encodeURIComponent(q)+"/cids/JSON",{signal:timeout(),next:{revalidate:3600}});
      if(!response.ok)throw new Error("PubChem returned HTTP "+response.status);
      const data=await response.json();
      for(const cid of (data.IdentifierList?.CID||[]).slice(0,3)){
        const assays=await fetch("https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/cid/"+cid+"/aids/JSON",{signal:timeout(),next:{revalidate:3600}});
        if(!assays.ok)continue;
        const payload=await assays.json();
        for(const aid of (payload.InformationList?.Information?.[0]?.AID||[]).slice(0,20)){
          const evidence={source:"PubChem BioAssay" as const,sourceId:String(aid),sourceUrl:"https://pubchem.ncbi.nlm.nih.gov/bioassay/"+aid,compoundName:q,targetName:"",organism:"",endpoint:"BioAssay summary (no normalized potency value)",value:null,unit:null,relation:"",assayDescription:"PubChem AID reference; inspect the assay record for endpoint and numeric potency.",citation:String(cid)};
          records.push({...evidence,evidence});
        }
      }
    }catch(error){errors.push(error instanceof Error?error.message:"PubChem lookup failed");}
  }
  const selectableCount=records.filter(r=>r.value!==null&&r.relation==="="&&["IC50","EC50","KI","KD"].includes(r.endpoint.toUpperCase())).length;
  return {ok:true as const,records,selectableCount,errors,retrievedAt:new Date().toISOString()};
}
