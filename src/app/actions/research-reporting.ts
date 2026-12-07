"use server";
import {createClient} from "@/lib/supabase/server";

const REPORT_TABLES=[
  ["programmes","programmes"],
  ["disease investigations","disease_investigations"],
  ["biological records","biological_records"],
  ["pathogen variants","pathogen_variants"],
  ["targets","targets"],
  ["compounds","compounds"],
  ["vaccine research","vaccine_research_records"],
  ["immunoinformatics","immunoinformatics_analyses"],
  ["diagnostic research","diagnostic_research_records"],
  ["evidence sources","evidence_sources"],
  ["evidence relationships","evidence_relationships"],
  ["experiments","experiments"],
  ["assay observations","assay_results"],
  ["assay execution deviations","assay_execution_deviations"],
  ["dose-response curves","dose_response_curves"],
  ["research protocols","research_protocol_records"],
  ["screening jobs","screening_jobs"],
  ["candidate assessments","candidate_assessments"],
  ["programme governance charters","programme_governance_charters"],
  ["programme milestones","programme_milestones"],
  ["programme reviews","programme_reviews"],
  ["stage-gate decisions","stage_gate_decisions"],
  ["scientific candidates","scientific_candidates"],
  ["scientific engine jobs","scientific_engine_jobs"],
  ["research artefacts","research_artifacts"],
  ["research artefact links","research_artifact_links"],
  ["literature sources","literature_sources"],
  ["literature source links","literature_source_links"],
  ["biological target assessments","biological_targets"],
] as const;

type DbClient=Awaited<ReturnType<typeof createClient>>;
async function loadOrgRows(client:DbClient,table:string,org:string,limit:number){
 const source=client.from(table as never) as unknown as {select:(columns:string)=>{eq:(column:string,value:string)=>{order:(column:string,options:{ascending:boolean})=>{limit:(count:number)=>Promise<{data:unknown[]|null;error:unknown}>}}}};
 return source.select("*").eq("organisation_id",org).order("created_at",{ascending:false}).limit(limit);
}

export async function getResearchPortfolioReport(){
 const supabase=await createClient();
 const {data:{user},error:authError}=await supabase.auth.getUser();
 if(authError||!user)return{ok:false as const,message:"Sign in to view research reporting."};
 const {data:memberships,error:membershipError}=await supabase.from("organisation_memberships").select("organisation_id,role").eq("user_id",user.id);
 if(membershipError||!memberships?.length)return{ok:false as const,message:"No accessible MARKOS BIO research workspace."};
 if(memberships.length!==1)return{ok:false as const,message:"Select one active research workspace before reporting."};
 const membership=memberships[0] as unknown as {organisation_id:string;role:string};const org=membership.organisation_id;
 const results=await Promise.all(REPORT_TABLES.map(async([label,table])=>{
  const {data,error}=await loadOrgRows(supabase,table,org,1000);
  return{label,table,rows:(data??[]) as Record<string,unknown>[],error:Boolean(error)};
 }));
 const {data:audit,error:auditError}=await supabase.from("audit_events").select("id,action,entity_type,entity_id,actor_id,occurred_at,change_summary").eq("organisation_id",org).order("occurred_at",{ascending:false}).limit(100);
 const {data:versions,error:versionError}=await supabase.from("record_versions").select("id,entity_type,entity_id,version_number,operation,changed_by,changed_at").eq("organisation_id",org).order("changed_at",{ascending:false}).limit(100);
 const modules=results.map(x=>({label:x.label,table:x.table,count:x.rows.length,limited:x.rows.length===1000,unavailable:x.error}));
 const rows=(table:string)=>results.find(x=>x.table===table)?.rows??[];
 const programmes=rows("programmes") as unknown as {id:string;name:string;disease_area:string;discovery_stage:string;status:string}[];
 const programmeReports=programmes.map(p=>{
  const programmeRows=(table:string)=>rows(table).filter(r=>r.programme_id===p.id);
  const linkedDiseaseIds=programmeRows("vaccine_research_records")
   .concat(programmeRows("immunoinformatics_analyses"),programmeRows("diagnostic_research_records"),programmeRows("targets"))
   .map(r=>String(r.disease_investigation_id??"")).filter(Boolean);
  const directDiseaseIds=rows("disease_investigations").filter(r=>r.programme_id===p.id).map(r=>String(r.id));
  const diseaseIds=new Set([...directDiseaseIds,...linkedDiseaseIds]);
  const targetIds=new Set(programmeRows("targets").map(r=>String(r.id)));
  const linkedBiologicalIds=programmeRows("vaccine_research_records")
   .concat(programmeRows("immunoinformatics_analyses"))
   .map(r=>String(r.biological_record_id??"")).filter(Boolean);
  const directBiologicalIds=rows("biological_records").filter(r=>r.programme_id===p.id).map(r=>String(r.id));
  const biologicalIds=new Set([...directBiologicalIds,...linkedBiologicalIds]);
  for(const b of rows("biological_records"))if(b.target_id&&targetIds.has(String(b.target_id)))biologicalIds.add(String(b.id));
  const count=(table:string)=>programmeRows(table).length;
  return{id:p.id,name:p.name,diseaseArea:p.disease_area,stage:p.discovery_stage,status:p.status,records:{diseaseInvestigations:rows("disease_investigations").filter(r=>diseaseIds.has(String(r.id))),biologicalRecords:rows("biological_records").filter(r=>biologicalIds.has(String(r.id))),pathogenVariants:rows("pathogen_variants").filter(r=>diseaseIds.has(String(r.disease_investigation_id))),targets:programmeRows("targets"),compounds:programmeRows("compounds"),vaccineResearch:programmeRows("vaccine_research_records"),immunoinformatics:programmeRows("immunoinformatics_analyses"),diagnostics:programmeRows("diagnostic_research_records"),evidenceSources:programmeRows("evidence_sources"),evidenceRelationships:programmeRows("evidence_relationships"),screeningJobs:programmeRows("screening_jobs"),experiments:programmeRows("experiments"),assayObservations:programmeRows("assay_results"),assayExecutionDeviations:programmeRows("assay_execution_deviations"),doseResponseCurves:programmeRows("dose_response_curves"),researchProtocols:programmeRows("research_protocol_records"),candidateAssessments:programmeRows("candidate_assessments"),scientificCandidates:programmeRows("scientific_candidates"),scientificEngineJobs:programmeRows("scientific_engine_jobs"),researchArtifacts:programmeRows("research_artifacts"),researchArtifactLinks:programmeRows("research_artifact_links"),literatureSources:rows("literature_sources").filter(source=>programmeRows("literature_source_links").some(link=>String(link.literature_source_id)===String(source.id))),literatureSourceLinks:programmeRows("literature_source_links"),biologicalTargets:programmeRows("biological_targets"),governanceCharters:programmeRows("programme_governance_charters"),milestones:programmeRows("programme_milestones"),programmeReviews:programmeRows("programme_reviews"),stageGateDecisions:programmeRows("stage_gate_decisions")},counts:{
   diseaseInvestigations:rows("disease_investigations").filter(r=>diseaseIds.has(String(r.id))).length,
   biologicalRecords:rows("biological_records").filter(r=>biologicalIds.has(String(r.id))).length,
   pathogenVariants:rows("pathogen_variants").filter(r=>diseaseIds.has(String(r.disease_investigation_id))).length,
   targets:count("targets"),compounds:count("compounds"),vaccineResearch:count("vaccine_research_records"),immunoinformatics:count("immunoinformatics_analyses"),diagnosticResearch:count("diagnostic_research_records"),evidenceSources:count("evidence_sources"),evidenceRelationships:count("evidence_relationships"),experiments:count("experiments"),assayObservations:count("assay_results"),assayExecutionDeviations:count("assay_execution_deviations"),doseResponseCurves:count("dose_response_curves"),researchProtocols:count("research_protocol_records"),screeningJobs:count("screening_jobs"),candidateAssessments:count("candidate_assessments"),governanceCharters:count("programme_governance_charters"),milestones:count("programme_milestones"),programmeReviews:count("programme_reviews"),stageGateDecisions:count("stage_gate_decisions"),scientificCandidates:count("scientific_candidates"),scientificEngineJobs:count("scientific_engine_jobs"),researchArtifacts:count("research_artifacts"),researchArtifactLinks:count("research_artifact_links"),literatureSourceLinks:count("literature_source_links"),biologicalTargets:count("biological_targets")
  }};
 });
 const provenance={
  vaccine:{total:rows("vaccine_research_records").length,withSources:rows("vaccine_research_records").filter(r=>Boolean(r.source_references)).length,withSequenceFingerprint:rows("vaccine_research_records").filter(r=>Boolean(r.antigen_sequence_sha256)).length},
  immunoinformatics:{total:rows("immunoinformatics_analyses").length,withToolVersion:rows("immunoinformatics_analyses").filter(r=>Boolean(r.tool_version)).length,withExternalRunIds:rows("immunoinformatics_analyses").filter(r=>Boolean(r.external_pipeline_id)&&Boolean(r.external_result_id)).length,withSequenceFingerprint:rows("immunoinformatics_analyses").filter(r=>Boolean(r.input_sequence_sha256)).length},
  diagnostics:{total:rows("diagnostic_research_records").length,withSources:rows("diagnostic_research_records").filter(r=>Boolean(r.source_references)).length,withStudyDesign:rows("diagnostic_research_records").filter(r=>Boolean(r.analytical_study_design)).length,withReferenceMethod:rows("diagnostic_research_records").filter(r=>Boolean(r.reference_method)).length}
 };
 return{ok:true as const,generatedAt:new Date().toISOString(),organisationRole:membership.role,modules,programmes:programmeReports,provenance,audit:audit??[],versions:versions??[],warnings:[...results.filter(x=>x.error).map(x=>x.label+" could not be queried."),...(auditError?["Audit events could not be queried."]:[]),...(versionError?["Record versions could not be queried."]:[]),...modules.filter(x=>x.limited).map(x=>x.label+" is capped at 1,000 records in this report.")],scope:"Organisation-scoped report of persisted research records. Counts indicate records, not validated scientific findings or completed experiments."};
}
