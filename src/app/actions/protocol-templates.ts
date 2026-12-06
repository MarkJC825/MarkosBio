"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

async function ctx() {
 const db:any=await createClient();
 const {data:{user},error}=await db.auth.getUser();
 if(error||!user)return {error:"Authentication required." as const};
 const {data:members,error:memberError}=await db.from("organisation_memberships").select("organisation_id,role").eq("user_id",user.id);
 if(memberError||!members?.length)return {error:"No accessible research workspace." as const};
 if(members.length!==1)return {error:"Select one active workspace before continuing." as const};
 return {db,user,org:String(members[0].organisation_id),role:String(members[0].role)};
}
const writers=["owner","admin","principal_investigator","researcher"];
export async function listProtocolTemplates(){
 const c=await ctx();if("error"in c)return{ok:false as const,message:c.error,templates:[]};
 const {data,error}=await c.db.from("protocol_templates").select("*").eq("organisation_id",c.org).order("updated_at",{ascending:false}).limit(250);
 if(error)return{ok:false as const,message:"Could not load protocol templates.",templates:[]};
 return{ok:true as const,templates:data??[]};
}
export async function saveProtocolTemplate(input:{name:string;description:string;templateType:"wet_lab_sop"|"docking_protocol"|"qc_rule_set";programmeId?:string|null;protocolDefinition:Record<string,unknown>;plateRoles:Record<string,unknown>;measurementUnits:Record<string,unknown>;qcThresholds:Record<string,unknown>;isShared?:boolean}){
 const c=await ctx();if("error"in c)return{ok:false as const,message:c.error};
 if(!writers.includes(c.role))return{ok:false as const,message:"Your workspace role cannot create protocol templates."};
 const name=input.name.trim();if(name.length<3||name.length>140)return{ok:false as const,message:"Template name must be 3–140 characters."};
 if(input.programmeId){const {data,error}=await c.db.from("programmes").select("id").eq("id",input.programmeId).eq("organisation_id",c.org).maybeSingle();if(error||!data)return{ok:false as const,message:"Programme is not in this workspace."};}
 const {data:latest}=await c.db.from("protocol_templates").select("version").eq("organisation_id",c.org).eq("name",name).eq("template_type",input.templateType).order("version",{ascending:false}).limit(1).maybeSingle();
 const {data,error}=await c.db.from("protocol_templates").insert({organisation_id:c.org,programme_id:input.programmeId||null,name,description:input.description.trim()||null,template_type:input.templateType,version:Number(latest?.version||0)+1,is_shared:Boolean(input.isShared),protocol_definition:input.protocolDefinition,plate_roles:input.plateRoles,measurement_units:input.measurementUnits,qc_thresholds:input.qcThresholds,created_by:c.user.id}).select("*").single();
 if(error)return{ok:false as const,message:"Could not save template. Check its name and programme."};
 revalidatePath("/protocols");return{ok:true as const,template:data};
}
export async function cloneProtocolTemplate(templateId:string){
 const c=await ctx();if("error"in c)return{ok:false as const,message:c.error};
 if(!templateId)return{ok:false as const,message:"Select a protocol template."};
 const {data:source,error}=await c.db.from("protocol_templates").select("*").eq("id",templateId).eq("organisation_id",c.org).maybeSingle();
 if(error||!source)return{ok:false as const,message:"Template is unavailable in this workspace."};
 const clone={...source,id:undefined,name:source.name+" (copy)",version:1,is_shared:false,created_by:c.user.id,created_at:undefined,updated_at:undefined};
 const {data,error:insertError}=await c.db.from("protocol_templates").insert(clone).select("*").single();
 if(insertError)return{ok:false as const,message:"Could not clone protocol template."};
 revalidatePath("/protocols");return{ok:true as const,template:data};
}
