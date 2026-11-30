"use client";
import { createContext,useContext,useEffect,useMemo,useState, type ReactNode } from "react";
export type Programme={id:string;name:string;diseaseArea:string;stage:string;status:string;question:string;rationale:string;createdAt:string};
export type Target={id:string;programmeId:string;name:string;gene:string;organism:string;uniprot:string;targetClass:string;rationale:string;evidenceStatus:string;createdAt:string};
export type Compound={id:string;programmeId:string;name:string;smiles:string;inchiKey:string;formula:string;source:string;reference:string;evidenceStatus:string;notes:string;createdAt:string};
export type Evidence={id:string;programmeId:string;title:string;type:string;doi:string;url:string;year:string;summary:string;createdAt:string};
export type Experiment={id:string;programmeId:string;name:string;type:string;protocol:string;system:string;controls:string;conditions:string;replicates:string;status:string;result:string;limitations:string;date:string;createdAt:string};
export type ScreenJob={id:string;programmeId:string;name:string;targetId:string;compoundSet:string;method:string;parameters:string;status:string;createdAt:string};
export type Store={programmes:Programme[];targets:Target[];compounds:Compound[];evidence:Evidence[];experiments:Experiment[];screenJobs:ScreenJob[]};
const empty:Store={programmes:[],targets:[],compounds:[],evidence:[],experiments:[],screenJobs:[]};
type ContextValue={data:Store;ready:boolean;add:<K extends keyof Store>(key:K,item:Store[K][number])=>void;remove:<K extends keyof Store>(key:K,id:string)=>void};
const Context=createContext<ContextValue|null>(null);
const STORAGE_KEY="markos-bio-discovery-os-v1";
export function DemoProvider({children}:{children:ReactNode}){
 const [data,setData]=useState<Store>(empty);const [ready,setReady]=useState(false);
 useEffect(()=>{try{const raw=localStorage.getItem(STORAGE_KEY);if(raw){const parsed=JSON.parse(raw) as Partial<Store>;setData({...empty,...parsed});}}catch{}setReady(true);},[]);
 useEffect(()=>{if(ready){try{localStorage.setItem(STORAGE_KEY,JSON.stringify(data));}catch{}}},[data,ready]);
 const value=useMemo<ContextValue>(()=>({data,ready,add:(key,item)=>setData(prev=>({...prev,[key]:[item,...prev[key]]})),remove:(key,id)=>setData(prev=>({...prev,[key]:prev[key].filter((item)=>item.id!==id)}))}),[data,ready]);
 return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function useDemo(){const value=useContext(Context);if(!value)throw new Error("useDemo must be used within DemoProvider");return value;}
export function makeId(){return typeof crypto!=="undefined"&&"randomUUID"in crypto?crypto.randomUUID():String(Date.now())+Math.random().toString(36).slice(2);}
