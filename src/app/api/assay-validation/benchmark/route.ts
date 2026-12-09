import {NextResponse} from "next/server";
import {scoreHeldOutPotencyPairs} from "@/lib/held-out-benchmark";
export const runtime="nodejs";
export async function POST(request:Request){
 try{
  const body=await request.json() as {pairs?:Parameters<typeof scoreHeldOutPotencyPairs>[0]};
  const scored=scoreHeldOutPotencyPairs(body.pairs??[]);
  return NextResponse.json({...scored,method:"Compound-level held-out prediction/reference comparison.",limitations:["The API cannot independently verify the held-out declaration or citations; retain model split manifests and source identifiers for audit.","Reference values must not be used to fit or tune predictions for the same compound.","R² is unstable for small reference sets.","Two-fold accuracy uses an absolute pIC50 error threshold of log10(2)."],warning:"Interpret results as retrospective validation only when every compound was excluded from model fitting and hyperparameter selection before predictions were generated."});
 }catch(e){return NextResponse.json({error:e instanceof Error?e.message:"Benchmark failed."},{status:400});}
}