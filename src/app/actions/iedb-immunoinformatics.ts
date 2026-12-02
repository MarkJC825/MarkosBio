"use server";
import { createClient } from "@/lib/supabase/server";

const API="https://api-nextgen-tools.iedb.org/api/v1";
type AnalysisType="mhc_i_binding"|"mhc_ii_binding";
async function getWorkspace(){
 const supabase=await createClient();
 const {data:{user},error:authError}=await supabase.auth.getUser();
 if(authError||!user)return{error:"Sign in before running an immunoinformatics analysis." as const};
 const {data,error}=await supabase.from("organisation_memberships").select("organisation_id").eq("user_id",user.id);
 if(error||!data?.length)return{error:"A MARKOS BIO research workspace is required." as const};
 const memberships=data as unknown as {organisation_id:string}[];
 if(memberships.length!==1)return{error:"Select one active research workspace before continuing." as const};
 return{supabase,organisationId:memberships[0].organisation_id};
}
export async function submitIedbMhcPrediction(input:{biologicalRecordId:string;analysisType:AnalysisType;alleles:string;peptideLengthMin:number;peptideLengthMax:number;method?:string}){
 if(!input||!["mhc_i_binding","mhc_ii_binding"].includes(input.analysisType)||!input.biologicalRecordId)return{ok:false as const,message:"Choose a protein sequence and MHC class."};
 const alleles=input.alleles.split(",").map(x=>x.trim()).filter(Boolean);
 if(!alleles.length||alleles.length>30||alleles.some(x=>!/^HLA-[A-Z0-9*:-]+$/.test(x)))return{ok:false as const,message:"Enter 1 to 30 comma-separated HLA allele names, such as HLA-A*02:01."};
 const min=input.peptideLengthMin,max=input.peptideLengthMax;
 if(!Number.isInteger(min)||!Number.isInteger(max)||min<8||max>25||min>max||max-min>5)return{ok:false as const,message:"Choose peptide lengths from 8 to 25 with a maximum range width of 5."};
 const c=await getWorkspace();if("error"in c)return{ok:false as const,message:c.error};
 const table=c.supabase.from("biological_records" as never) as unknown as {select:(s:string)=>{eq:(k:string,v:string)=>{eq:(k:string,v:string)=>{maybeSingle:()=>Promise<{data:unknown;error:unknown}>}}}};
 const {data,error}=await table.select("id,record_type,label,content_text,organism,accession,source_name,source_version,sha256").eq("id",input.biologicalRecordId).eq("organisation_id",c.organisationId).maybeSingle();
 if(error||!data)return{ok:false as const,message:"Could not load the selected biological record."};
 const record=data as {record_type:string;label:string;content_text:string;organism:string|null;accession:string|null;source_name:string|null;source_version:string|null;sha256:string};
 if(record.record_type!=="protein_sequence")return{ok:false as const,message:"IEDB MHC prediction requires a protein sequence record."};
 const sequence=record.content_text.replace(/^>[^\n]*\n/gm,"").replace(/\s+/g,"").toUpperCase();
 if(!sequence||sequence.length>100000||/[^ACDEFGHIKLMNPQRSTVWYBXZJUO*]/.test(sequence))return{ok:false as const,message:"The selected record does not contain a supported protein sequence."};
 const group=input.analysisType==="mhc_i_binding"?"mhci":"mhcii";
 const allowedMethods=input.analysisType==="mhc_i_binding"?["netmhcpan_el","netmhcpan_ba","netmhcpan","ann","smm","smmpmbec","comblib_sidney2008","consensus","mhcflurry","mhcnp","pickpocket"]:["netmhciipan_el","netmhciipan_ba","netmhciipan","nn_align","smm_align","comblib","tepitope","consensus"];
 const method=input.method??(input.analysisType==="mhc_i_binding"?"netmhcpan_el":"netmhciipan_el");
 if(!allowedMethods.includes(method))return{ok:false as const,message:"The selected predictor is not supported for this MHC class."};
 const body={pipeline_id:"",run_stage_range:[1,1],stages:[{stage_number:1,tool_group:group,input_sequence_text:">"+record.label+"\n"+sequence,input_parameters:{alleles:alleles.join(","),peptide_length_range:[min,max],predictors:[{type:"binding",method}]}}]};
 try{
  const response=await fetch(API+"/pipeline",{method:"POST",headers:{"accept":"application/json","content-type":"application/json"},body:JSON.stringify(body),cache:"no-store",signal:AbortSignal.timeout(45000)});
  const payload=await response.json().catch(()=>null);
  if(!response.ok||!payload?.result_id)return{ok:false as const,message:payload?.detail||payload?.message||"IEDB did not accept the prediction request. Review the allele names and input sequence."};
  if(Array.isArray(payload.errors)&&payload.errors.length)return{ok:false as const,message:"IEDB rejected the request: "+JSON.stringify(payload.errors).slice(0,1000)};
  return{ok:true as const,resultId:String(payload.result_id),pipelineId:String(payload.pipeline_id??""),toolName:method,toolVersion:method+" · IEDB Next-Generation Tools API",pipelineSpecId:String(payload.pipeline_spec_id??""),sequenceLabel:record.label,alleles:alleles.join(","),analysisType:input.analysisType,submittedAt:new Date().toISOString(),warnings:Array.isArray(payload.warnings)?payload.warnings:[],submissionPayload:payload,inputSequenceSha256:record.sha256,toolParameters:{alleles:alleles.join(","),peptide_length_range:[min,max],predictor:method,pipeline_spec_id:String(payload.pipeline_spec_id??"")}};
 }catch(error){return{ok:false as const,message:error instanceof Error&&error.name==="TimeoutError"?"IEDB submission timed out. Check the IEDB service and retry.":"Could not reach the IEDB prediction service."};}
}
export async function getIedbMhcResult(resultId:string){
 if(typeof resultId!=="string"||!/^[-A-Za-z0-9._]+$/.test(resultId)||resultId.length>160)return{ok:false as const,message:"Invalid IEDB result identifier."};
 const c=await getWorkspace();if("error"in c)return{ok:false as const,message:c.error};
 try{
  const response=await fetch(API+"/results/"+encodeURIComponent(resultId),{headers:{accept:"application/json"},cache:"no-store",signal:AbortSignal.timeout(30000)});
  const payload=await response.json().catch(()=>null);
  if(!response.ok||!payload)return{ok:false as const,message:"Could not retrieve the IEDB result."};
  const apiStatus=String(payload.status??payload.data?.status??"unknown").toLowerCase();
  const apiErrors=Array.isArray(payload.data?.errors)?payload.data.errors:[];
  const status=apiErrors.length||apiStatus==="error"||apiStatus==="failed"?"error":apiStatus;
  const rawTables=payload.data?.results;
  const tables=Array.isArray(rawTables)?rawTables.filter((item:unknown)=>Boolean(item)&&typeof item==="object"&&Array.isArray((item as {table_columns?:unknown}).table_columns)&&Array.isArray((item as {table_data?:unknown}).table_data)).map((item:unknown)=>{
   const table=item as {type?:unknown;table_columns:Array<{name?:unknown;display_name?:unknown;description?:unknown;type?:unknown;source?:unknown;hidden?:unknown}>;table_data:unknown[]};
   return {
    type:String(table.type??"result_table"),
    columns:table.table_columns.map(column=>({name:String(column.name??""),displayName:String(column.display_name??column.name??"Column"),description:String(column.description??""),dataType:String(column.type??"text"),source:String(column.source??""),hidden:Boolean(column.hidden)})),
    rows:table.table_data.filter((row):row is unknown[]=>Array.isArray(row))
   };
  }):[];
  return{ok:true as const,status,payload,tables,message:apiErrors.length?apiErrors.map((e:unknown)=>String(e)).join("; ").slice(0,1200):undefined};
 }catch{return{ok:false as const,message:"Could not reach the IEDB results service."};}
}
