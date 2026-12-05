"use client";
import {useEffect,useState} from "react";
import {getActiveProgrammePreference,setActiveProgrammePreference} from "@/app/actions/workspace-preferences";
import {listResearchRecords} from "@/app/actions/research-records";
export function ActiveProgrammeSelector(){
 const [items,setItems]=useState<{id:string;name:string}[]>([]),[value,setValue]=useState(""),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 useEffect(()=>{let live=true;Promise.all([listResearchRecords("programmes"),getActiveProgrammePreference()]).then(([p,a])=>{if(!live)return;if(p.ok)setItems(p.records.map((r:Record<string,unknown>)=>({id:String(r.id),name:String(r.name)})));if(a.ok)setValue(a.programmeId);});return()=>{live=false;};},[]);
 async function change(next:string){setValue(next);setBusy(true);setMessage("");const r=await setActiveProgrammePreference(next);setBusy(false);if(!r.ok){setMessage(r.message??"Could not save selection.");const a=await getActiveProgrammePreference();if(a.ok)setValue(a.programmeId);}}
 return <label className="flex items-center gap-2 text-xs text-slate-400"><span className="hidden sm:inline">Active programme</span><select aria-label="Active programme" value={value} disabled={busy} onChange={e=>void change(e.target.value)} className="max-w-[190px] rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-100"><option value="">All programmes</option>{items.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select>{message&&<span role="status">{message}</span>}</label>;
}
