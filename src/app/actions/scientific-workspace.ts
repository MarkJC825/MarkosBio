"use server";
import { createClient } from "@/lib/supabase/server";

async function context(){
 const supabase=await createClient();const {data:{user}}=await supabase.auth.getUser();
 if(!user)return {error:"Authentication required." as const};
 const {data:members,error}=await supabase.from("organisation_memberships").select("organisation_id,role").eq("user_id",user.id);
 const memberRows=(members??[]) as {organisation_id:string;role:string}[];
 if(error||!memberRows.length)return {error:"No accessible research workspace." as const};
 if(memberRows.length!==1)return {error:"Select an active organisation before managing assay methods." as const};
 return {supabase,user,org:memberRows[0].organisation_id,role:memberRows[0].role};
}
export async function listAssayMethodVersions(programmeId?:string){
 const c=await context();if("error" in c)return {ok:false as const,message:c.error,records:[]};
 let q=(c.supabase as any).from("assay_method_versions").select("*").eq("organisation_id",c.org).order("created_at",{ascending:false});
 if(programmeId)q=q.eq("programme_id",programmeId);
 const {data,error}=await q;
 if(error)return {ok:false as const,message:"Could not load assay methods.",records:[]};
 return {ok:true as const,records:data??[]};
}
export async function createAssayMethodVersion(input:{programmeId?:string;title:string;methodCode?:string;methodKind?:string;endpointDefinitions:unknown[];controlDefinitions?:Record<string,unknown>;normalizationConfig?:Record<string,unknown>;modelOptions?:unknown[];reviewRequired?:boolean;status?:"draft"|"approved"}){
 const c=await context();if("error" in c)return {ok:false as const,message:c.error};
 if(!input.title?.trim()||!Array.isArray(input.endpointDefinitions)||!input.endpointDefinitions.length)return {ok:false as const,message:"Provide a method title and at least one endpoint definition."};
 if(input.endpointDefinitions.some(x=>!x||typeof x!=="object"||!("key" in x)||!("label" in x)))return {ok:false as const,message:"Every endpoint needs a stable key and display label."};
 if(input.status==="approved"&&!["owner","admin","principal_investigator"].includes(c.role))return {ok:false as const,message:"Only a PI or workspace administrator may approve an assay method."};
 const {data,error}=await (c.supabase as any).from("assay_method_versions").insert({organisation_id:c.org,programme_id:input.programmeId||null,title:input.title.trim(),method_code:input.methodCode?.trim()||null,method_kind:input.methodKind||"custom",endpoint_definitions:input.endpointDefinitions,control_definitions:input.controlDefinitions??{},normalization_config:input.normalizationConfig??{},model_options:input.modelOptions??[],review_required:!!input.reviewRequired,status:input.status??"draft",created_by:c.user.id}).select("*").single();
 if(error)return {ok:false as const,message:"Could not save assay method. Check programme and endpoint definitions."};
 return {ok:true as const,record:data};
}
export async function reviewAssayObservation(input:{experimentId:string;observationId:string;decision:"include"|"exclude";reason:string}){
 const c=await context();if("error" in c)return {ok:false as const,message:c.error};
 if(!input.reason?.trim()||input.reason.trim().length<3)return {ok:false as const,message:"A review reason is required."};
 const {data:observation,error:readError}=await (c.supabase as any).from("assay_results").select("id,programme_id,experiment_id").eq("id",input.observationId).eq("experiment_id",input.experimentId).eq("organisation_id",c.org).maybeSingle();
 if(readError||!observation)return {ok:false as const,message:"Observation not found in the selected experiment."};
 const {data,error}=await (c.supabase as any).from("assay_observation_reviews").insert({organisation_id:c.org,programme_id:observation.programme_id,experiment_id:input.experimentId,observation_id:input.observationId,decision:input.decision,reason:input.reason.trim(),reviewer_id:c.user.id}).select("*").single();
 if(error)return {ok:false as const,message:"Could not save the observation review decision."};
 return {ok:true as const,record:data};
}
export async function listAssayObservationReviews(experimentId:string){
 const c=await context();if("error" in c)return {ok:false as const,message:c.error,records:[]};
 if(!experimentId)return {ok:false as const,message:"Select an experiment.",records:[]};
 const {data,error}=await (c.supabase as any).from("assay_observation_reviews").select("*").eq("organisation_id",c.org).eq("experiment_id",experimentId).order("created_at",{ascending:true});
 if(error)return {ok:false as const,message:"Could not load observation review history.",records:[]};
 return {ok:true as const,records:data??[]};
}
export async function saveAssayAnalysisRun(input:{experimentId:string;assayMethodVersionId?:string;analysisKind:"descriptive"|"qc"|"dose_response"|"other_model";endpointKey?:string;endpointLabel:string;modelKey?:string;normalizationConfig?:Record<string,unknown>;controlConfig?:Record<string,unknown>;inputObservationIds:string[];includedObservationIds:string[];excludedObservationIds?:string[];parameters?:Record<string,unknown>;diagnostics?:Record<string,unknown>;results?:Record<string,unknown>;status?:"completed"|"provisional"|"draft"}){
 const c=await context();if("error" in c)return {ok:false as const,message:c.error};
 if(!input.experimentId||!input.endpointLabel.trim()||!input.inputObservationIds.length)return {ok:false as const,message:"Select an experiment, endpoint and source observations."};
 const {data:experiment,error:expError}=await (c.supabase as any).from("experiments").select("id,programme_id,assay_method_version_id").eq("id",input.experimentId).eq("organisation_id",c.org).maybeSingle();
 if(expError||!experiment)return {ok:false as const,message:"Experiment not found in this organisation."};
 const methodId=input.assayMethodVersionId||experiment.assay_method_version_id||null;
 if(methodId){const {data:method,error:methodError}=await (c.supabase as any).from("assay_method_versions").select("id,programme_id").eq("id",methodId).eq("organisation_id",c.org).maybeSingle();if(methodError||!method)return {ok:false as const,message:"Selected assay method is not accessible in this organisation."};if(method.programme_id&&method.programme_id!==experiment.programme_id)return {ok:false as const,message:"Selected assay method belongs to a different programme."};}
 const ids=[...new Set(input.inputObservationIds)];
 const {data:observations,error:obsError}=await (c.supabase as any).from("assay_results").select("id,experiment_id").eq("organisation_id",c.org).eq("experiment_id",input.experimentId).in("id",ids);
 if(obsError||(observations??[]).length!==ids.length)return {ok:false as const,message:"Every analysis input must be a saved observation from this experiment."};
 const included=[...new Set(input.includedObservationIds)],excluded=[...new Set(input.excludedObservationIds??[])];
 if([...included,...excluded].some(id=>!ids.includes(id))||included.some(id=>excluded.includes(id)))return {ok:false as const,message:"Included and excluded observation IDs must be disjoint subsets of the analysis inputs."};
 const {data,error}=await (c.supabase as any).from("assay_analysis_runs").insert({organisation_id:c.org,programme_id:experiment.programme_id,experiment_id:input.experimentId,assay_method_version_id:methodId,analysis_kind:input.analysisKind,endpoint_key:input.endpointKey||null,endpoint_label:input.endpointLabel,model_key:input.modelKey||null,normalization_config:input.normalizationConfig??{},control_config:input.controlConfig??{},input_observation_ids:ids,included_observation_ids:included,excluded_observation_ids:excluded,parameters:input.parameters??{},diagnostics:input.diagnostics??{},results:input.results??{},status:input.status??"completed",created_by:c.user.id}).select("*").single();
 if(error)return {ok:false as const,message:"Could not persist the reproducible analysis run."};
 return {ok:true as const,record:data};
}
export async function createAssayPublicationManifest(input:{experimentId:string;analysisRunId?:string;title:string;sourceObservationIds:string[];manifest:Record<string,unknown>;checksumSha256?:string}){
 const c=await context();if("error" in c)return {ok:false as const,message:c.error};
 if(!input.title.trim()||!input.sourceObservationIds.length)return {ok:false as const,message:"An export title and source observation IDs are required."};
 const {data:experiment,error:expError}=await (c.supabase as any).from("experiments").select("id,programme_id").eq("id",input.experimentId).eq("organisation_id",c.org).maybeSingle();
 if(expError||!experiment)return {ok:false as const,message:"Experiment not found."};
 if(input.analysisRunId){const {data:run,error:runError}=await (c.supabase as any).from("assay_analysis_runs").select("id").eq("id",input.analysisRunId).eq("organisation_id",c.org).eq("experiment_id",input.experimentId).maybeSingle();if(runError||!run)return {ok:false as const,message:"Linked analysis run must belong to this experiment and organisation."};}
 const ids=[...new Set(input.sourceObservationIds)];
 const {data:obs,error:obsError}=await (c.supabase as any).from("assay_results").select("id").eq("organisation_id",c.org).eq("experiment_id",input.experimentId).in("id",ids);
 if(obsError||(obs??[]).length!==ids.length)return {ok:false as const,message:"Export sources must all belong to the selected experiment."};
 const {data,error}=await (c.supabase as any).from("assay_publication_exports").insert({organisation_id:c.org,programme_id:experiment.programme_id,experiment_id:input.experimentId,analysis_run_id:input.analysisRunId||null,title:input.title.trim(),source_observation_ids:ids,manifest:input.manifest,checksum_sha256:input.checksumSha256||null,created_by:c.user.id}).select("*").single();
 if(error)return {ok:false as const,message:"Could not save the publication export manifest."};
 return {ok:true as const,record:data};
}
