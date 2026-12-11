"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
import {listProgrammeResearchTracks} from "@/app/actions/programme-research-tracks";
import {getActiveProgrammePreference} from "@/app/actions/workspace-preferences";
type Props={programmeId?:string;active:"therapeutics"|"vaccines";therapeuticsHref:string;vaccinesHref:string};
export function DualTrackTabs({programmeId,active,therapeuticsHref,vaccinesHref}:Props){
 const [enabled,setEnabled]=useState(false);
 useEffect(()=>{let live=true;(async()=>{let id=programmeId;if(!id){const pref=await getActiveProgrammePreference();id=pref.ok?pref.programmeId??undefined:undefined;}if(!id){if(live)setEnabled(false);return;}const r=await listProgrammeResearchTracks(id);const keys=new Set(r.ok?r.records.filter((x:any)=>x.enabled).map((x:any)=>String(x.track_key)):[]);if(live)setEnabled(keys.has("small_molecule_discovery")&&keys.has("vaccine_immunoinformatics"));})();return()=>{live=false}},[programmeId]);
 if(!enabled)return null;
 return <nav aria-label="Countermeasure research tracks" className="my-4 inline-flex flex-wrap gap-1 rounded-xl border border-slate-700 bg-slate-900 p-1"><Link href={therapeuticsHref} aria-current={active==="therapeutics"?"page":undefined} className={"rounded-lg px-4 py-2 text-sm font-medium "+(active==="therapeutics"?"bg-cyan-800 text-white":"text-slate-300 hover:bg-slate-800")}>Therapeutics</Link><Link href={vaccinesHref} aria-current={active==="vaccines"?"page":undefined} className={"rounded-lg px-4 py-2 text-sm font-medium "+(active==="vaccines"?"bg-cyan-800 text-white":"text-slate-300 hover:bg-slate-800")}>Vaccines</Link></nav>;
}
