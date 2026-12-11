import {NextResponse} from "next/server";
import {REPURPOSING_PACKS,resolvePubChem} from "@/lib/repurposing-packs";
export const runtime="nodejs";
export async function GET(req:Request){const key=new URL(req.url).searchParams.get("key")??"";const pack=REPURPOSING_PACKS[key];if(!pack)return NextResponse.json({error:"Unknown pack",available:Object.values(REPURPOSING_PACKS).map(p=>({key:p.key,name:p.name,pathogenClass:p.pathogenClass}))},{status:404});const compounds=await Promise.all(pack.compounds.map(resolvePubChem));return NextResponse.json({...pack,compounds,verifiedCount:compounds.filter(c=>c.verified).length,unresolved:compounds.filter(c=>!c.verified).map(c=>c.name),source:"PubChem PUG REST"});}
