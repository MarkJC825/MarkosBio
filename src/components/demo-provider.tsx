"use client";
import { createContext,useContext,useEffect,useMemo,useState,type ReactNode } from "react";
export type Programme={id:string;name:string;diseaseArea:string;stage:string;status:string;question:string;rationale:string;createdAt:string};
export type Target={id:string;programmeId:string;name:string;gene:string;organism:string;uniprot:string;targetClass:string;rationale:string;evidenceStatus:string;createdAt:string};
export type Compound={id:string;programmeId:string;name:string;smiles:string;inchiKey:string;formula:string;source:string;reference:string;evidenceStatus:string;notes:string;createdAt:string};
export type Evidence={id:string;programmeId:string;title:string;type:string;doi:string;url:string;year:string;summary:string;createdAt:string};
export type Experiment={id:string;programmeId:string;name:string;type:string;protocol:string;system:string;controls:string;conditions:string;replicates:string;status:string;result:string;limitations:string;date:string;createdAt:string};
export type ScreenJob={id:string;programmeId:string;name:string;targetId:string;compoundSet:string;method:string;parameters:string;status:string;createdAt:string};
export type CandidateAssessment={id:string;programmeId:string;compoundId:string;assessmentStage:string;decision:string;rationale:string;evidenceSummary:string;knownLiabilities:string;unresolvedQuestions:string;createdAt:string};
export type Store={programmes:Programme[];targets:Target[];compounds:Compound[];evidence:Evidence[];experiments:Experiment[];screenJobs:ScreenJob[];candidateAssessments:CandidateAssessment[]};
const empty:Store={programmes:[],targets:[],compounds:[],evidence:[],experiments:[],screenJobs:[],candidateAssessments:[]};
const keys=["programmes","targets","compounds","evidence","experiments","screenJobs","candidateAssessments"] as const;
type ContextValue={data:Store;ready:boolean;add:<K extends keyof Store>(key:K,item:Store[K][number])=>void;remove:<K extends keyof Store>(key:K,id:string)=>void;importData:(value:unknown)=>{ok:boolean;message:string}};
const Context=createContext<ContextValue|null>(null);
const STORAGE_KEY="markos-bio-discovery-os-v1";
function validStore(value:unknown):value is Partial<Store>{if(!value||typeof value!=="object")return false;const obj=value as Record<string,unknown>;return keys.every(key=>{if(obj[key]===undefined)return key==="candidateAssessments";return Array.isArray(obj[key])&&(obj[key] as unknown[]).every(row=>!!row&&typeof row==="object"&&typeof (row as {id?:unknown}).id==="string");})&&["programmes","targets","compounds","evidence","experiments","screenJobs"].every(key=>Array.isArray(obj[key]));}
export function DemoProvider({children}:{children:ReactNode}){
 const [data,setData]=useState<Store>(empty);const [ready,setReady]=useState(false);
 useEffect(()=>{try{const raw=localStorage.getItem(STORAGE_KEY);if(raw){const parsed=JSON.parse(raw);if(validStore(parsed))setData({...empty,...parsed});}}catch{}setReady(true);},[]);
 useEffect(()=>{if(ready){try{localStorage.setItem(STORAGE_KEY,JSON.stringify(data));}catch{}}},[data,ready]);
 const value=useMemo<ContextValue>(()=>({data,ready,add:(key,item)=>setData(prev=>({...prev,[key]:[item,...prev[key]]})),remove:(key,id)=>setData(prev=>{if(key==="programmes"){return {...prev,programmes:prev.programmes.filter(x=>x.id!==id),targets:prev.targets.filter(x=>x.programmeId!==id),compounds:prev.compounds.filter(x=>x.programmeId!==id),evidence:prev.evidence.filter(x=>x.programmeId!==id),experiments:prev.experiments.filter(x=>x.programmeId!==id),screenJobs:prev.screenJobs.filter(x=>x.programmeId!==id),candidateAssessments:prev.candidateAssessments.filter(x=>x.programmeId!==id)}}if(key==="targets")return {...prev,targets:prev.targets.filter(x=>x.id!==id),screenJobs:prev.screenJobs.filter(x=>x.targetId!==id)};if(key==="compounds")return {...prev,compounds:prev.compounds.filter(x=>x.id!==id),candidateAssessments:prev.candidateAssessments.filter(x=>x.compoundId!==id)};return {...prev,[key]:prev[key].filter(item=>item.id!==id)};}),importData:(value)=>{const candidate=value&&typeof value==="object"&&"data"in value?(value as {data:unknown}).data:value;if(!validStore(candidate))return {ok:false,message:"This file is not a valid MARKOS BIO workspace export."};setData({...empty,...candidate});return {ok:true,message:"Workspace data imported successfully."};}}),[data,ready]);
 return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function useDemo(){const value=useContext(Context);if(!value)throw new Error("useDemo must be used within DemoProvider");return value;}
export function makeId(){return typeof crypto!=="undefined"&&"randomUUID"in crypto?crypto.randomUUID():String(Date.now())+Math.random().toString(36).slice(2);}
