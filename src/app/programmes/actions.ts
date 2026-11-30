"use server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
export async function createProgramme(formData: FormData) {
 const name=String(formData.get("name")||"").trim();
 const diseaseArea=String(formData.get("disease_area")||"").trim();
 const researchQuestion=String(formData.get("research_question")||"").trim();
 const rationale=String(formData.get("rationale")||"").trim();
 if(name.length<2||name.length>160||diseaseArea.length<2||diseaseArea.length>160) redirect("/programmes?error=validation");
 const supabase=await createClient();
 const {data:{user}}=await supabase.auth.getUser(); if(!user) redirect("/login");
 const {data:membership}=await supabase.from("organisation_memberships").select("organisation_id,role").eq("user_id",user.id).order("created_at",{ascending:true}).limit(1).maybeSingle();
 if(!membership) redirect("/onboarding");
 if(!["owner","admin","researcher","contributor"].includes(membership.role)) redirect("/programmes?error=permission");
 const slug=name.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,120)+"-"+crypto.randomUUID().slice(0,8);
 const {error}=await supabase.from("programmes").insert({organisation_id:membership.organisation_id,name,slug,disease_area:diseaseArea,research_question:researchQuestion||null,rationale:rationale||null,created_by:user.id});
 if(error) redirect("/programmes?error=create_failed");
 redirect("/programmes?created=1");
}