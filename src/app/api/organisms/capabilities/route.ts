import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
export const runtime="nodejs";
const domains=["taxonomy","nucleotide","protein","structure","chemical","bioactivity","literature"];
export async function GET(req:Request){
 const group=new URL(req.url).searchParams.get("group")??"other";if(!["virus","bacterium","archaeon","fungus","protozoan","helminth","other"].includes(group))return NextResponse.json({error:"Unsupported organism group."},{status:400});
 const supabase=await createClient();const {data:{user},error}=await supabase.auth.getUser();if(error||!user)return NextResponse.json({error:"Authentication required."},{status:401});
 const {data:members,error:me}=await supabase.from("organisation_memberships").select("organisation_id").eq("user_id",user.id);if(me||!members?.length)return NextResponse.json({error:"Research workspace membership required."},{status:403});if(members.length!==1)return NextResponse.json({error:"Select one active workspace."},{status:409});
 const {data:profiles,error:pe}=await (supabase as any).from("organism_capability_profiles").select("*").eq("organism_group",group).eq("active",true);if(pe)return NextResponse.json({error:"Capability profiles unavailable.",detail:pe.message},{status:500});
 const profile=profiles?.sort((a:any,b:any)=>b.version.localeCompare(a.version))[0]??null;
 return NextResponse.json({organismGroup:group,profile,domains,notConfiguredDomains:domains.filter(x=>!profile?.supported_domains?.includes(x)),message:profile?"Profile declares data domains and workflow boundaries. It does not guarantee an analysis implementation exists for every domain.":"No specialist profile exists; general evidence-first workflows only.",caveat:"Capabilities are advisory metadata until connected to tested executable workflow implementations."});
}