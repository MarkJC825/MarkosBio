"use server";
import {createClient} from "@/lib/supabase/server";
async function context(){
 const supabase=await createClient();
 const {data:{user}}=await supabase.auth.getUser();
 if(!user)return {error:"Sign in to select a programme." as const};
 const {data:memberships,error}=await supabase.from("organisation_memberships").select("organisation_id").eq("user_id",user.id);
 if(error||!memberships?.length)return {error:"No research workspace is linked to this account." as const};
 if(memberships.length!==1)return {error:"This account belongs to multiple workspaces; active workspace selection is required." as const};
 return {supabase,user,org:(memberships[0] as {organisation_id:string}).organisation_id};
}
export async function getWorkspaceEnvironment(){
 const c=await context();if("error" in c)return {ok:false as const,message:c.error};
 const {data,error}=await (c.supabase as any).from("user_workspace_preferences").select("active_environment").eq("user_id",c.user.id).eq("organisation_id",c.org).maybeSingle();
 if(error)return {ok:false as const,message:"Could not load research environment."};
 return {ok:true as const,environment:(data?.active_environment==="sandbox"?"sandbox":"live") as "live"|"sandbox"};
}
export async function setWorkspaceEnvironment(environment:"live"|"sandbox"){
 const c=await context();if("error" in c)return {ok:false as const,message:c.error};
 if(environment!=="live"&&environment!=="sandbox")return {ok:false as const,message:"Invalid research environment."};
 const {error}=await (c.supabase as any).from("user_workspace_preferences").upsert({user_id:c.user.id,organisation_id:c.org,active_environment:environment,updated_at:new Date().toISOString()},{onConflict:"user_id,organisation_id"});
 if(error)return {ok:false as const,message:"Could not change research environment."};
 return {ok:true as const};
}
export async function getActiveProgrammePreference(){
 const c=await context();if("error" in c)return {ok:false as const,message:c.error};
 const {data,error}=await c.supabase.from("user_workspace_preferences").select("active_programme_id").eq("user_id",c.user.id).eq("organisation_id",c.org).maybeSingle();
 if(error)return {ok:false as const,message:"Could not load your active programme preference."};
 return {ok:true as const,programmeId:(data as {active_programme_id:string|null}|null)?.active_programme_id??""};
}
export async function setActiveProgrammePreference(programmeId:string){
 const c=await context();if("error" in c)return {ok:false as const,message:c.error};
 if(programmeId){
  const {data,error}=await c.supabase.from("programmes").select("id").eq("id",programmeId).eq("organisation_id",c.org).maybeSingle();
  if(error||!data)return {ok:false as const,message:"Choose a programme in your current research workspace."};
 }
 const {error}=await (c.supabase as any).from("user_workspace_preferences").upsert({user_id:c.user.id,organisation_id:c.org,active_programme_id:programmeId||null,updated_at:new Date().toISOString()},{onConflict:"user_id,organisation_id"});
 if(error)return {ok:false as const,message:"Could not save the active programme preference."};
 return {ok:true as const};
}
