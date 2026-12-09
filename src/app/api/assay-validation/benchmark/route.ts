import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { fitFourPL } from "@/lib/dose-response";
export const runtime="nodejs";
export async function POST(request:Request){
 try{
  const supabase=await createClient();const {data:{user}}=await supabase.auth.getUser();if(!user)return NextResponse.json({error:"Authentication required."},{status:401});
  const body=await request.json() as {experimentId?:string;referenceRecords?:Array<{compoundId:string;pIC50:number;source:string;doi?:string}>};
  if(!body.experimentId)return NextResponse.json({error:"experimentId is required."},{status:400});
  if(!Array.isArray(body.referenceRecords)||!body.referenceRecords.length)return NextResponse.json({error:"Provide independent held-out reference records with compoundId, pIC50 and source."},{status:400});
  if(body.referenceRecords.some(x=>!x.compoundId||!Number.isFinite(x.pIC50)||!x.source))return NextResponse.json({error:"Each reference record requires a compoundId, numeric pIC50 and source."},{status:400});
  const {data:memberships}=await supabase.from("organisation_memberships").select("organisation_id").eq("user_id",user.id);
  if(!memberships?.length)return NextResponse.json({error:"No research workspace."},{status:403});
  if(memberships.length!==1)return NextResponse.json({error:"Select one active research workspace."},{status:403});
  const org=memberships[0].organisation_id;
  const {data:experiment,error:expError}=await supabase.from("experiments").select("id").eq("id",body.experimentId).eq("organisation_id",org).maybeSingle();
  if(expError||!experiment)return NextResponse.json({error:"Experiment is not accessible."},{status:404});
  const {data:rows,error}=await supabase.from("assay_results").select("id,compound_id,concentration_numeric,concentration_unit,value_numeric,endpoint,provenance_type,is_excluded").eq("organisation_id",org).eq("experiment_id",body.experimentId).eq("is_excluded",false);
  if(error)return NextResponse.json({error:error.message},{status:500});
  const refs=new Map(body.referenceRecords.map(x=>[x.compoundId,x]));
  const groups=new Map<string,NonNullable<typeof rows>>();
  for(const row of rows||[]){if(row.provenance_type==="measured_wet_lab"||!row.compound_id||!row.concentration_numeric||!refs.has(row.compound_id))continue;const key=[row.compound_id,row.endpoint,row.concentration_unit].join("|");groups.set(key,[...(groups.get(key)||[]),row]);}
  const benchmark=[];
  for(const [key,group] of groups){const points=group.map(x=>({concentration:Number(x.concentration_numeric),response:Number(x.value_numeric)}));try{const fit=fitFourPL(points);const reference=refs.get(String(group[0].compound_id))!;const unit=String(group[0].concentration_unit||"");const molar=fit.ec50*(unit==="µM"?1e-6:unit==="nM"?1e-9:unit==="mM"?1e-3:unit==="M"?1:NaN);if(!(molar>0))continue;const predictedPIC50=-Math.log10(molar);benchmark.push({group:key,compoundId:reference.compoundId,n:points.length,predictedPIC50,referencePIC50:reference.pIC50,errorPIC50:predictedPIC50-reference.pIC50,referenceSource:reference.source,referenceDOI:reference.doi||null,fit:{ec50:fit.ec50,hillSlope:fit.hillSlope,r2:fit.r2,ci95:[fit.ec50CiLow,fit.ec50CiHigh]}});}catch{}}
  const n=benchmark.length,mean=benchmark.reduce((s,x)=>s+x.referencePIC50,0)/(n||1),sst=benchmark.reduce((s,x)=>s+Math.pow(x.referencePIC50-mean,2),0),sse=benchmark.reduce((s,x)=>s+x.errorPIC50*x.errorPIC50,0),within=benchmark.filter(x=>Math.abs(x.errorPIC50)<=Math.log10(2)).length;
  return NextResponse.json({benchmark,metrics:{n,r2:n>1&&sst>0?1-sse/sst:null,twoFoldAccuracy:n?within/n:null,withinTwoFold:within},method:"Per-compound held-out reference comparison. Each reference record must be independent of the simulation and assay fit.",warning:"This benchmark measures agreement with supplied reference pIC50 records. It is not a validated QSAR performance claim unless compounds were held out before model development and references were independently curated."});
 }catch(e){return NextResponse.json({error:e instanceof Error?e.message:"Benchmark failed."},{status:500});}
}
