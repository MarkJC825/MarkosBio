"use server";
import {createClient} from "@/lib/supabase/server";

const REPORT_TABLES=[
  ["programmes","programmes"],
  ["disease investigations","disease_investigations"],
  ["biological records","biological_records"],
  ["targets","targets"],
  ["compounds","compounds"],
  ["vaccine research","vaccine_research_records"],
  ["immunoinformatics","immunoinformatics_analyses"],
  ["diagnostic research","diagnostic_research_records"],
  ["evidence sources","evidence_sources"],
  ["evidence relationships","evidence_relationships"],
  ["experiments","experiments"],
  ["assay observations","assay_results"],
  ["screening jobs","screening_jobs"],
  ["candidate assessments","candidate_assessments"],
] as const;

export async function getResearchPortfolioReport(){
 const supabase=await createClient();
 const {data:{user},error:authError}=await supabase.auth.getUser();
 if(authError||!user)return{ok:false as const,message:"Sign in to view research reporting."};
 const {data:memberships,error:membershipError}=await supabase.from("organisation_memberships").select("organisation_id,role").eq("user_id",user.id);
 if(membershipError||!memberships?.length)return{ok:false as const,message:"No accessible MARKOS BIO research workspace."};
 if(memberships.length!==1)return{ok:false as const,message:"Select one active research workspace before reporting."};
 const org=memberships[0].organisation_id;
 const results=await Promise.all(REPORT_TABLES.map(async([label,table])=>{
  const {data,error}=await supabase.from(table as never).select("*").eq("organisation_id",org).order("created_at",{ascending:false}).limit(1000);
  return{label,table,rows:(data??[]) as Record<string,unknown>[],error:Boolean(error)};
 }));
 const {data:audit,error:auditError}=await supabase.from("audit_events").select("id,action,entity_type,entity_id,actor_id,occurred_at,change_summary").eq("organisation_id",org).order("occurred_at",{ascending:false}).limit(100);
 const {data:versions,error:versionError}=await supabase.from("record_versions").select("id,entity_type,entity_id,version_number,operation,changed_by,changed_at").eq("organisation_id",org).order("changed_at",{ascending:false}).limit(100);
 const {data:programmes}=await supabase.from("programmes").select("id,name,disease_area,discovery_stage,status,created_at").eq("organisation_id",org).order("created_at",{ascending:false});
 const modules=results.map(x=>({label:x.label,table:x.table,count:x.rows.length,limited:x.rows.length===1000,unavailable:x.error}));
 const programmeReports=(programmes??[]).map(p=>{
  const count=(table:string)=>results.find(x=>x.table===table)?.rows.filter(r=>r.programme_id===p.id).length??0;
  return{id:p.id,name:p.name,diseaseArea:p.disease_area,stage:p.discovery_stage,status:p.status,counts:{
   diseaseInvestigations:count("disease_investigations"),biologicalRecords:count("biological_records"),targets:count("targets"),compounds:count("compounds"),vaccineResearch:count("vaccine_research_records"),immunoinformatics:count("immunoinformatics_analyses"),diagnosticResearch:count("diagnostic_research_records"),evidenceSources:count("evidence_sources"),evidenceRelationships:count("evidence_relationships"),experiments:count("experiments"),assayObservations:count("assay_results"),screeningJobs:count("screening_jobs"),candidateAssessments:count("candidate_assessments")
  }};
 });
 return{ok:true as const,generatedAt:new Date().toISOString(),organisationRole:memberships[0].role,modules,programmes:programmeReports,audit:audit??[],versions:versions??[],warnings:[...results.filter(x=>x.error).map(x=>x.label+" could not be queried."),...(auditError?["Audit events could not be queried."]:[]),...(versionError?["Record versions could not be queried."]:[]),...modules.filter(x=>x.limited).map(x=>x.label+" is capped at 1,000 records in this report.")],scope:"Organisation-scoped report of persisted research records. Counts indicate records, not validated scientific findings or completed experiments."};
}
