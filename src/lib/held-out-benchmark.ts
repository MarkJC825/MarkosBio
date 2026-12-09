export type HeldOutPair={compoundId:string;predictedPIC50:number;referencePIC50:number;predictionSource:string;referenceSource:string;referenceDOI?:string;heldOutBeforeModelFit:boolean};
export function scoreHeldOutPotencyPairs(pairs:HeldOutPair[]){
 if(!Array.isArray(pairs)||pairs.length<3)throw new Error("At least three held-out compound pairs are required.");
 if(pairs.some(p=>!p.compoundId||!Number.isFinite(p.predictedPIC50)||!Number.isFinite(p.referencePIC50)||!p.predictionSource?.trim()||!p.referenceSource?.trim()||p.heldOutBeforeModelFit!==true))throw new Error("Each pair requires finite predicted and reference pIC50, source records and an explicit held-out declaration.");
 if(new Set(pairs.map(p=>p.compoundId)).size!==pairs.length)throw new Error("Duplicate compound IDs are not allowed.");
 const errors=pairs.map(p=>p.predictedPIC50-p.referencePIC50),n=errors.length,mean=pairs.reduce((s,p)=>s+p.referencePIC50,0)/n,sst=pairs.reduce((s,p)=>s+(p.referencePIC50-mean)**2,0),sse=errors.reduce((s,e)=>s+e*e,0),within=errors.filter(e=>Math.abs(e)<=Math.log10(2)).length;
 return {pairs:pairs.map((p,i)=>({...p,errorPIC50:errors[i],foldError:Math.pow(10,Math.abs(errors[i]))})),metrics:{n,r2:sst>0?1-sse/sst:null,maePIC50:errors.reduce((s,e)=>s+Math.abs(e),0)/n,rmsePIC50:Math.sqrt(sse/n),biasPIC50:errors.reduce((s,e)=>s+e,0)/n,twoFoldAccuracy:within/n,withinTwoFold:within}};
}