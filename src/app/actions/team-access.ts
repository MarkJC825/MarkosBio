"use server";
import {createClient} from "@/lib/supabase/server";
import {revalidatePath} from "next/cache";
async function ctx(){
 const supabase=await createClient();const {data:{user}}=await supabase.auth.getUser();
 if(!user)return {error:"Authentication required." as const};
 const {data,error}=await supabase.from("organisation_memberships").select("organisation_id,role").eq("user_id",user.id);
 if(error||!data?.length)return {error:"No accessible research workspace." as const};
 if(data.length!==1)return {error:"This account belongs to multiple workspaces; choose an active workspace." as const};
 const membership=data[0] as {organisation_id:string;role:string};
 return {supabase,user,org:membership.organisation_id,role:membership.role};
}
export async function getTeamAccessData(){
 const c=await ctx();if("error" in c)return {ok:false as const,message:c.error};
 const [members,programmes,assignments]=await Promise.all([
  c.supabase.from("organisation_memberships").select("id,user_id,role,created_at").eq("organisation_id",c.org).order("created_at",{ascending:true}),
  c.supabase.from("programmes").select("id,name,disease_area,status").eq("organisation_id",c.org).order("name"),
  (c.supabase as any).from("programme_memberships").select("id,programme_id,user_id,programme_role,created_at").eq("organisation_id",c.org).order("created_at",{ascending:false})
 ]);
 if(members.error||programmes.error||assignments.error)return {ok:false as const,message:"Could not load complete team and programme assignment records."};
 return {ok:true as const,role:c.role,userId:c.user.id,members:members.data??[],programmes:programmes.data??[],assignments:assignments.data??[]};
}
export async function assignProgrammeMember(input:{programmeId:string;userId:string;programmeRole:string}){
 const c=await ctx();if("error" in c)return {ok:false as const,message:c.error};
 if(!["owner","admin","principal_investigator"].includes(c.role))return {ok:false as const,message:"Only workspace leadership can manage programme assignments."};
 if(!input.programmeId||!input.userId||!["programme_lead","supervisor","research_scientist","data_steward","external_reviewer","read_only"].includes(input.programmeRole))return {ok:false as const,message:"Choose a programme, existing workspace member and valid programme role."};
 const {data:programme,error:programmeError}=await c.supabase.from("programmes").select("id").eq("id",input.programmeId).eq("organisation_id",c.org).maybeSingle();
 if(programmeError||!programme)return {ok:false as const,message:"The selected programme is not in this workspace."};
 const {data:member,error:memberError}=await c.supabase.from("organisation_memberships").select("user_id").eq("organisation_id",c.org).eq("user_id",input.userId).maybeSingle();
 if(memberError||!member)return {ok:false as const,message:"The selected person is not a member of this workspace."};
 const {error}=await (c.supabase as any).from("programme_memberships").upsert({organisation_id:c.org,programme_id:input.programmeId,user_id:input.userId,programme_role:input.programmeRole,created_by:c.user.id},{onConflict:"programme_id,user_id"});
 if(error)return {ok:false as const,message:"Could not save programme assignment."};
 revalidatePath("/memberships");revalidatePath("/research-governance");return {ok:true as const};
}
export async function removeProgrammeMemberAssignment(id:string){
 const c=await ctx();if("error" in c)return {ok:false as const,message:c.error};
 if(!["owner","admin","principal_investigator"].includes(c.role))return {ok:false as const,message:"Only workspace leadership can manage programme assignments."};
 const {error}=await (c.supabase as any).from("programme_memberships").delete().eq("id",id).eq("organisation_id",c.org);
 if(error)return {ok:false as const,message:"Could not remove programme assignment."};
 revalidatePath("/memberships");return {ok:true as const};
}
