"use server";
import {revalidatePath} from "next/cache";
import {createClient} from "@/lib/supabase/server";
async function context(){const db:any=await createClient();const {data:{user},error}=await db.auth.getUser();if(error||!user)return{error:"Authentication required." as const};const {data:members,error:memberError}=await db.from("organisation_memberships").select("organisation_id,role").eq("user_id",user.id);if(memberError||!members?.length)return{error:"No research workspace access." as const};if(members.length!==1)return{error:"Select one active workspace." as const};return{db,user,org:String(members[0].organisation_id),role:String(members[0].role)};}
export async function getOperationalInbox(){const c=await context();if("error"in c)return{ok:false as const,message:c.error,notifications:[]};const {data,error}=await c.db.from("operational_notifications").select("id,event_type,title,message,resource_type,resource_id,read_at,created_at,programme_id").eq("organisation_id",c.org).eq("recipient_user_id",c.user.id).order("created_at",{ascending:false}).limit(100);if(error)return{ok:false as const,message:"Could not load operational notifications.",notifications:[]};return{ok:true as const,notifications:data??[]};}
export async function markOperationalNotificationRead(id:string){const c=await context();if("error"in c)return{ok:false as const,message:c.error};if(!id)return{ok:false as const,message:"Notification ID is required."};const {error}=await c.db.from("operational_notifications").update({read_at:new Date().toISOString()}).eq("id",id).eq("organisation_id",c.org).eq("recipient_user_id",c.user.id);if(error)return{ok:false as const,message:"Could not mark notification as read."};revalidatePath("/research-activity");return{ok:true as const};}
export async function getResearchActivity(){
 const c=await context();if("error"in c)return{ok:false as const,message:c.error,programmes:[],workflows:[]};
 const names=["programmes","programme_milestones","stage_gate_decisions","scientific_engine_jobs","research_artifacts","scientific_candidates"];
 const results=await Promise.all(names.map(async table=>{const {data,error}=await c.db.from(table).select("*").eq("organisation_id",c.org).limit(1000);return{table,data:data??[],error};}));
 const failed=results.find(x=>x.error);if(failed)return{ok:false as const,message:`Could not load ${failed.table} activity data. Check its workspace access and schema.`,programmes:[],workflows:[]};
 const map=Object.fromEntries(results.map(x=>[x.table,x.data])) as Record<string,any[]>;
 const programmes=map.programmes.map(p=>{const milestones=map.programme_milestones.filter(x=>x.programme_id===p.id);const gates=map.stage_gate_decisions.filter(x=>x.programme_id===p.id);const candidates=map.scientific_candidates.filter(x=>x.programme_id===p.id);const done=milestones.filter(x=>x.status==="completed").length;const completeness=milestones.length?Math.round(done/milestones.length*100):0;return{id:p.id,name:p.name??p.title??"Research programme",milestoneCount:milestones.length,completedMilestones:done,completeness,pendingReviews:gates.filter(x=>x.status==="pending").length,candidates:candidates.length};});
 const [projectResult,workflowResult]=await Promise.all([
  c.db.from("research_projects").select("id,title,status,updated_at").eq("organisation_id",c.org).neq("status","archived").order("updated_at",{ascending:false}).limit(100),
  c.db.from("scientific_workflow_instances").select("id,project_id,template_key,template_version,status,started_at").eq("organisation_id",c.org).order("started_at",{ascending:false}).limit(200)
 ]);
 if(projectResult.error||workflowResult.error)return{ok:false as const,message:"Could not load research project workflow activity.",programmes,workflows:[]};
 const projects=projectResult.data??[];
 const projectById=new Map(projects.map((project:any)=>[project.id,project]));
 // Keep this index focused on active projects; archived-project workflows remain in their audit history.
 const instances=(workflowResult.data??[]).filter((item:any)=>projectById.has(item.project_id));
 const ids=instances.map((item:any)=>item.id);
 const {data:steps,error:stepError}=ids.length?await c.db.from("scientific_workflow_steps").select("workflow_instance_id,status").eq("organisation_id",c.org).in("workflow_instance_id",ids):{data:[],error:null};
 if(stepError)return{ok:false as const,message:"Could not load workflow step activity.",programmes,workflows:[]};
 const workflows=instances.map((workflow:any)=>{const project=projects.find((item:any)=>item.id===workflow.project_id);const ownSteps=(steps??[]).filter((step:any)=>step.workflow_instance_id===workflow.id);const counts=Object.fromEntries(["blocked","available","in_progress","queued","running","review_required","completed","failed","waived"].map(status=>[status,ownSteps.filter((step:any)=>step.status===status).length]));return{...workflow,project_title:project?.title??"Research project",project_status:project?.status??"unknown",step_count:ownSteps.length,step_counts:counts};});
 return{ok:true as const,programmes,workflows,totals:{jobs:map.scientific_engine_jobs.length,artefacts:map.research_artifacts.length,candidates:map.scientific_candidates.length,projects:projects.length,workflowInstances:instances.length,workflowSteps:(steps??[]).length}};
}
