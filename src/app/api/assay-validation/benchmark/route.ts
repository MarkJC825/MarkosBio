import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { fitFourPL } from "@/lib/dose-response";
export const runtime="nodejs";
export async function POST(request:Request){
 try{
  const supabase=await createClient();const {data:{user}}=await supabase.auth.getUser();if(!user)return NextResponse.json({error:"Authentication required."},{status:401});
  const body=await request.json() as {experimentId?:string;referenceEndpoint?:string};
  if(!body.experimentId)return NextResponse.json({error:"experimentId is required."},{status:400});
  const {data:membership}=await supabase.from("organisation_memberships").select("organisation_id").eq("user_id",user.id).maybeSingle();
  if(!membership)return NextResponse.json({error:"No research workspace."},{status:403});
  const {data:rows,error}=await supabase.from("assay_results").select("id,compound_id,concentration_numeric,concentration_unit,value_numeric,endpoint,provenance_type,is_excluded,simulation_manifest").eq("organisation_id",membership.organisation_id).eq("experiment_id",body.experimentId).eq("is_excluded",false);
  if(error)return NextResponse.json({error:error.message},{status:500});
  const groups=new Map<string,typeof rows>();
  for(const row of rows||[]){if(row.provenance_type==="measured_wet_lab"||!row.compound_id||!row.concentration_numeric)continue;const key=row.compound_id+"|"+row.endpoint+"|"+row.concentration_unit;groups.set(key,[...(groups.get(key)||[]),row]);}
  const benchmark=[];
  for(const [key,group] of groups){const points=group.map(x=>({concentration:Number(x.concentration_numeric),response:Number(x.value_numeric)}));try{const fit=fitFourPL(points);const reference=Number(body.referenceEndpoint);benchmark.push({group:key,n:points.length,predictedPIC50:-Math.log10(fit.ec50*(group[0].concentration_unit==="µM"?1e-6:group[0].concentration_unit==="nM"?1e-9:1)),referencePIC50:Number.isFinite(reference)?reference:null,fit:{ec50:fit.ec50,hillSlope:fit.hillSlope,r2:fit.r2,ci95:[fit.ec50CiLow,fit.ec50CiHigh]},limitations:"This endpoint is a retrospective descriptive benchmark; reference potency must be supplied from an independent held-out source."});}catch{}}
  const scored=benchmark.filter(x=>x.referencePIC50!==null);const errors=scored.map(x=>Math.abs(x.predictedPIC50-x.referencePIC50!));const r2=scored.length>1?1-errors.reduce((s,x)=>s+x*x,0)/scored.reduce((s,x)=>s+(x.predictedPIC50-scored.reduce((a,b)=>a+b.predictedPIC50,0)/scored.length)**2,0):null;
  return NextResponse.json({benchmark,metrics:{n:scored.length,r2,twoFoldAccuracy:scored.length?errors.filter(x=>x<=Math.log10(2)).length/scored.length:null},warning:"Do not interpret model-fit EC50 as independent prediction accuracy. Populate referencePIC50 with held-out published values before reporting validation."});
 }catch(e){return NextResponse.json({error:e instanceof Error?e.message:"Benchmark failed."},{status:500});}
}