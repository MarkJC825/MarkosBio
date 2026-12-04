"use client";
import { createContext,useContext,useEffect,useMemo,useRef,useState,type ReactNode } from "react";
export type DiseaseInvestigation={id:string;name:string;disease:string;pathogen:string;pathogenType:string;geographicScope:string;population:string;researchQuestion:string;evidenceSummary:string;sourceReferences:string;confidence:"low"|"moderate"|"high"|"unassessed";priority:"routine"|"elevated"|"high"|"critical";status:"proposed"|"under_review"|"active"|"closed";createdAt:string};
export type Programme={id:string;name:string;diseaseArea:string;stage:string;status:string;question:string;rationale:string;createdAt:string};
export type OrganisationMember={id:string;name:string;email:string;role:"principal_investigator"|"supervisor"|"research_scientist"|"data_steward"|"external_reviewer"|"workspace_administrator"|"read_only_collaborator";status:"invited"|"active"|"suspended";notes:string;createdAt:string};
export type ProgrammeAssignment={id:string;programmeId:string;memberId:string;programmeRole:"programme_lead"|"supervisor"|"research_scientist"|"data_steward"|"external_reviewer"|"read_only";status:"active"|"pending"|"ended";scopeNotes:string;createdAt:string};
export type ProgrammeGovernance={id:string;programmeId:string;programmeLeadMemberId:string;supervisorMemberId:string;reviewCadenceDays:number;nextReviewDate:string;charter:string;successCriteria:string;gateCriteria:string;updatedAt:string};
export type ProgrammeMilestone={id:string;programmeId:string;title:string;description:string;ownerMemberId:string;dueDate:string;status:"planned"|"in_progress"|"blocked"|"completed";completionNote:string;createdAt:string};
export type ProgrammeReview={id:string;programmeId:string;reviewerMemberId:string;reviewDate:string;reviewType:"scheduled"|"stage_gate"|"exception";decision:"continue"|"continue_with_actions"|"hold"|"close";rationale:string;actions:string;nextReviewDate:string;createdAt:string};
export type StageGate={id:string;programmeId:string;gateKey:string;fromStage:string;toStage:string;criteria:string[];completedCriteria:string[];status:"draft"|"submitted"|"under_review"|"approved"|"rejected"|"held";submittedByMemberId:string;reviewerMemberId:string;evidenceSummary:string;limitations:string;decisionRationale:string;conditions:string;createdAt:string;submittedAt?:string;decidedAt?:string};
export type Target={id:string;programmeId:string;name:string;gene:string;organism:string;uniprot:string;targetClass:string;taxonId?:string;proteinSequence?:string;sequenceSource?:string;structureAccession?:string;structureSource?:string;structureVersion?:string;rationale:string;evidenceStatus:string;createdAt:string};
export type Compound={id:string;programmeId:string;name:string;smiles:string;inchiKey:string;formula:string;source:string;reference:string;evidenceStatus:string;notes:string;createdAt:string};
export type Evidence={id:string;programmeId:string;title:string;type:string;doi:string;url:string;year:string;summary:string;createdAt:string};
export type Experiment={id:string;programmeId:string;name:string;type:string;protocol:string;system:string;controls:string;conditions:string;replicates:string;status:string;result:string;limitations:string;date:string;createdAt:string};
export type AssayObservation={id:string;experimentId:string;programmeId:string;compoundId:string;targetId:string;sampleId:string;readout:string;value:number;unit:string;replicate:number;replicateType:"biological"|"technical";controlRole:"test_sample"|"positive_control"|"negative_control"|"vehicle_control"|"blank";conditions:string;rawDataReference:string;interpretation:string;evidenceClass:"observed"|"derived";createdAt:string};
export type ScreenJob={id:string;programmeId:string;name:string;targetId:string;compoundSet:string;method:string;parameters:string;status:string;createdAt:string;libraryId?:string;libraryVersionId?:string;inputCompoundIds?:string[];softwareVersion?:string;protocolVersion?:string;randomSeed?:string};
export type CandidateAssessment={id:string;programmeId:string;compoundId:string;assessmentStage:string;decision:string;rationale:string;evidenceSummary:string;knownLiabilities:string;unresolvedQuestions:string;createdAt:string};
export type EvidenceLink={id:string;programmeId:string;sourceType:string;sourceId:string;sourceVersionId?:string;targetType:string;targetId:string;targetVersionId?:string;relationship:string;rationale:string;confidence:"high"|"moderate"|"low"|"unassessed";sourceReference:string;createdAt:string};
export type RecordVersion={id:string;entityType:string;entityId:string;programmeId:string;version:number;status:"baseline"|"draft"|"submitted"|"under_review"|"approved"|"rejected"|"held"|"superseded";snapshot:string;changeSummary:string;createdAt:string;createdBy:string;reviewedAt?:string;reviewedBy?:string;reviewComment?:string};
export type AuditEvent={id:string;entityType:string;entityId:string;action:"created"|"updated"|"deleted"|"imported";actor:string;occurredAt:string;summary:string;beforeSnapshot?:string;afterSnapshot?:string;source:"workspace"|"import";};
export type MolecularAnalysis={id:string;compoundId:string;submittedSmiles:string;canonicalSmiles:string;inchikey:string;inchi:string;formula:string;descriptors:Record<string,number>;rdkitVersion:string;pipeline:string;createdAt:string};
export type CompoundLibrary={id:string;programmeId:string;name:string;description:string;createdAt:string;updatedAt:string};
export type LibraryMember={id:string;libraryId:string;compoundId:string;rationale:string;addedAt:string};
export type LibraryVersion={id:string;libraryId:string;version:number;compoundIds:string[];compoundsSnapshot?:Compound[];notes:string;createdAt:string};
export type Store={diseaseInvestigations:DiseaseInvestigation[];organisationMembers:OrganisationMember[];programmeAssignments:ProgrammeAssignment[];programmeGovernance:ProgrammeGovernance[];programmeMilestones:ProgrammeMilestone[];programmeReviews:ProgrammeReview[];stageGates:StageGate[];programmes:Programme[];targets:Target[];compounds:Compound[];evidence:Evidence[];experiments:Experiment[];assayObservations:AssayObservation[];screenJobs:ScreenJob[];candidateAssessments:CandidateAssessment[];evidenceLinks:EvidenceLink[];recordVersions:RecordVersion[];auditEvents:AuditEvent[];molecularAnalyses:MolecularAnalysis[];compoundLibraries:CompoundLibrary[];libraryMembers:LibraryMember[];libraryVersions:LibraryVersion[]};
const empty:Store={diseaseInvestigations:[],organisationMembers:[],programmeAssignments:[],programmeGovernance:[],programmeMilestones:[],programmeReviews:[],stageGates:[],programmes:[],targets:[],compounds:[],evidence:[],experiments:[],assayObservations:[],screenJobs:[],candidateAssessments:[],evidenceLinks:[],recordVersions:[],auditEvents:[],molecularAnalyses:[],compoundLibraries:[],libraryMembers:[],libraryVersions:[]};
const keys=["diseaseInvestigations","organisationMembers","programmeAssignments","programmeGovernance","programmeMilestones","programmeReviews","stageGates","programmes","targets","compounds","evidence","experiments","assayObservations","screenJobs","candidateAssessments","evidenceLinks","recordVersions","auditEvents","molecularAnalyses","compoundLibraries","libraryMembers","libraryVersions"] as const;
type ContextValue={data:Store;ready:boolean;syncState:SyncState;syncMessage:string;add:<K extends keyof Store>(key:K,item:Store[K][number])=>void;update:<K extends keyof Store>(key:K,id:string,patch:Partial<Store[K][number]>)=>void;remove:<K extends keyof Store>(key:K,id:string)=>void;importData:(value:unknown)=>{ok:boolean;message:string}};
const Context=createContext<ContextValue|null>(null);
const STORAGE_KEY="markos-bio-discovery-os-v1";
type RemoteRow={entity_key:keyof Store;record_key:string;payload:Record<string,unknown>;programme_id?:string|null};
type SyncState="loading"|"synced"|"saving"|"error";
function rowKey(key:keyof Store|string,id:string){return String(key)+"::"+id;}
function toRemoteRows(store:Store):RemoteRow[]{
 return keys.flatMap(key=>(store[key] as Array<Record<string,unknown>>).map(record=>({
  entity_key:key,record_key:String(record.id),payload:record,
  programme_id:typeof record.programmeId==="string"?record.programmeId:null
 })));
}
function fromRemoteRows(rows:RemoteRow[]):Store{
 const next={...empty} as Store;
 for(const row of rows){
  if(!keys.includes(row.entity_key)||!row.payload||typeof row.payload!=="object")continue;
  const list=next[row.entity_key] as Array<Record<string,unknown>>;
  if(!list.some(item=>String(item.id)===row.record_key))list.push(row.payload);
 }
 return next;
}
function validStore(value:unknown):value is Partial<Store>{if(!value||typeof value!=="object")return false;const obj=value as Record<string,unknown>;return keys.every(key=>{if(obj[key]===undefined)return key==="diseaseInvestigations"||key==="stageGates"||key==="organisationMembers"||key==="programmeAssignments"||key==="programmeGovernance"||key==="programmeMilestones"||key==="programmeReviews"||key==="candidateAssessments"||key==="evidenceLinks"||key==="recordVersions"||key==="auditEvents"||key==="molecularAnalyses"||key==="compoundLibraries"||key==="libraryMembers"||key==="libraryVersions"||key==="assayObservations";return Array.isArray(obj[key])&&(obj[key] as unknown[]).every(row=>!!row&&typeof row==="object"&&typeof (row as {id?:unknown}).id==="string");})&&["programmes","targets","compounds","evidence","experiments","screenJobs"].every(key=>Array.isArray(obj[key]));}
export function DemoProvider({children}:{children:ReactNode}){
 const [data,setData]=useState<Store>(empty);const [ready,setReady]=useState(false);
 const [syncState,setSyncState]=useState<SyncState>("loading");const [syncMessage,setSyncMessage]=useState("Connecting to the shared Supabase workspace…");
 const baselineRef=useRef<Map<string,string>>(new Map());const syncingRef=useRef(false);const [syncTick,setSyncTick]=useState(0);
 useEffect(()=>{
  let cancelled=false;
  async function initialise(){
   try{
    const response=await fetch("/api/workspace-store",{cache:"no-store"});
    const payload=await response.json();
    if(!response.ok)throw new Error(payload.error||"Could not connect to Supabase.");
    let remoteRows=(payload.records||[]) as RemoteRow[];
    let remote=fromRemoteRows(remoteRows);
    let legacy:Partial<Store>|null=null;
    try{const raw=localStorage.getItem(STORAGE_KEY);if(raw){const parsed=JSON.parse(raw);if(validStore(parsed))legacy=parsed;}}catch{}
    if(legacy){
     const existing=new Set(remoteRows.map(row=>rowKey(row.entity_key,row.record_key)));
     const importRows=toRemoteRows({...empty,...legacy}).filter(row=>!existing.has(rowKey(row.entity_key,row.record_key)));
     if(importRows.length){
      const transfer=await fetch("/api/workspace-store",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({records:importRows})});
      const transferResult=await transfer.json();
      if(!transfer.ok||transferResult.accepted!==importRows.length)throw new Error("Legacy browser records were not fully transferred. The original browser copy has been retained.");
      const verified=await fetch("/api/workspace-store",{cache:"no-store"});
      const verifiedResult=await verified.json();
      if(!verified.ok)throw new Error("The transfer was submitted but could not be verified. The browser copy has been retained.");
      remoteRows=verifiedResult.records||[];
      const verifiedKeys=new Set(remoteRows.map((row:RemoteRow)=>rowKey(row.entity_key,row.record_key)));
      if(importRows.some(row=>!verifiedKeys.has(rowKey(row.entity_key,row.record_key))))throw new Error("Not every legacy record was verified in Supabase. The browser copy has been retained.");
     }
     try{localStorage.removeItem(STORAGE_KEY);}catch{}
     setSyncMessage("Legacy browser records transferred and verified in Supabase.");
    }else setSyncMessage("Connected to the shared Supabase research workspace.");
    remote=fromRemoteRows(remoteRows);
    baselineRef.current=new Map(toRemoteRows(remote).map(row=>[rowKey(row.entity_key,row.record_key),JSON.stringify(row.payload)]));
    if(!cancelled){setData(remote);setSyncState("synced");setReady(true);}
   }catch(error){
    if(!cancelled){setSyncState("error");setSyncMessage(error instanceof Error?error.message:"Could not initialise shared research storage.");setReady(true);}
   }
  }
  void initialise();return()=>{cancelled=true;};
 },[]);
 useEffect(()=>{
  if(!ready||syncState==="error"||syncingRef.current)return;
  const currentRows=toRemoteRows(data);
  const currentMap=new Map(currentRows.map(row=>[rowKey(row.entity_key,row.record_key),JSON.stringify(row.payload)]));
  const changed=currentRows.filter(row=>baselineRef.current.get(rowKey(row.entity_key,row.record_key))!==JSON.stringify(row.payload));
  const deleted=[...baselineRef.current.keys()].filter(key=>!currentMap.has(key)).map(key=>{const split=key.indexOf("::");return{entity_key:key.slice(0,split),record_key:key.slice(split+2)};});
  if(!changed.length&&!deleted.length)return;
  let cancelled=false;
  const timer=setTimeout(async()=>{
   syncingRef.current=true;setSyncState("saving");
   try{
    const response=await fetch("/api/workspace-store",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({records:changed,deleted})});
    const result=await response.json();
    if(!response.ok||result.accepted!==changed.length+deleted.length)throw new Error(result.error||"Workspace changes could not be saved.");
    for(const row of changed)baselineRef.current.set(rowKey(row.entity_key,row.record_key),JSON.stringify(row.payload));
    for(const item of deleted)baselineRef.current.delete(rowKey(item.entity_key,item.record_key));
    if(!cancelled){setSyncState("synced");setSyncMessage("All research changes are saved to Supabase.");}
   }catch(error){if(!cancelled){setSyncState("error");setSyncMessage(error instanceof Error?error.message:"Workspace sync failed.");}}
   finally{syncingRef.current=false;if(!cancelled)setSyncTick(v=>v+1);}
  },350);
  return()=>{cancelled=true;clearTimeout(timer);};
 },[data,ready,syncState,syncTick]);
  const value=useMemo<ContextValue>(()=>({data,ready,add:(key,item)=>setData(prev=>{const next={...prev,[key]:[item,...prev[key]]};if(key==="auditEvents"||key==="recordVersions")return next;const row=item as {id:string;programmeId?:string};const event:AuditEvent={id:makeId(),entityType:String(key),entityId:row.id,action:"created",actor:"Local workspace user",occurredAt:new Date().toISOString(),summary:"Record created in the local workspace.",afterSnapshot:JSON.stringify(item),source:"workspace"};const versionable=["diseaseInvestigations","programmes","targets","compounds","evidence","experiments","assayObservations","screenJobs","candidateAssessments","compoundLibraries","stageGates"];const baseline:RecordVersion|undefined=versionable.includes(String(key))?{id:makeId(),entityType:String(key),entityId:row.id,programmeId:row.programmeId||"",version:1,status:"baseline",snapshot:JSON.stringify(item),changeSummary:"Initial record snapshot captured at creation.",createdAt:new Date().toISOString(),createdBy:"Local workspace user"}:undefined;return {...next,recordVersions:baseline?[baseline,...prev.recordVersions]:prev.recordVersions,auditEvents:[event,...prev.auditEvents]};}),update:(key,id,patch)=>setData(prev=>{const current=(prev[key] as Array<{id:string}>).find(row=>row.id===id);if(!current)return prev;const updated={...current,...patch};const next={...prev,[key]:(prev[key] as Array<{id:string}>).map(row=>row.id===id?updated:row)};if(key==="auditEvents")return next;const event:AuditEvent={id:makeId(),entityType:String(key),entityId:id,action:"updated",actor:"Local workspace user",occurredAt:new Date().toISOString(),summary:key==="recordVersions"?"Record version or review status updated.":"Record fields updated in the local workspace.",beforeSnapshot:JSON.stringify(current),afterSnapshot:JSON.stringify(updated),source:"workspace"};return {...next,auditEvents:[event,...prev.auditEvents]};}),remove:(key,id)=>setData(prev=>{if(key==="programmes"){const removed=prev.programmes.find(x=>x.id===id);if(!removed)return prev;const event:AuditEvent={id:makeId(),entityType:"programmes",entityId:id,action:"deleted",actor:"Local workspace user",occurredAt:new Date().toISOString(),summary:"Programme deleted. Associated targets, compounds, evidence, experiments, screening jobs, assessments and library records may also have been removed.",beforeSnapshot:JSON.stringify(removed),source:"workspace"};return {...prev,programmes:prev.programmes.filter(x=>x.id!==id),programmeAssignments:prev.programmeAssignments.filter(x=>x.programmeId!==id),programmeGovernance:prev.programmeGovernance.filter(x=>x.programmeId!==id),programmeMilestones:prev.programmeMilestones.filter(x=>x.programmeId!==id),programmeReviews:prev.programmeReviews.filter(x=>x.programmeId!==id),stageGates:prev.stageGates.filter(x=>x.programmeId!==id),targets:prev.targets.filter(x=>x.programmeId!==id),compounds:prev.compounds.filter(x=>x.programmeId!==id),evidence:prev.evidence.filter(x=>x.programmeId!==id),experiments:prev.experiments.filter(x=>x.programmeId!==id),screenJobs:prev.screenJobs.filter(x=>x.programmeId!==id),candidateAssessments:prev.candidateAssessments.filter(x=>x.programmeId!==id),evidenceLinks:prev.evidenceLinks.filter(x=>x.programmeId!==id),molecularAnalyses:prev.molecularAnalyses.filter(x=>!prev.compounds.some(c=>c.id===x.compoundId&&c.programmeId===id)),compoundLibraries:prev.compoundLibraries.filter(x=>x.programmeId!==id),libraryMembers:prev.libraryMembers.filter(x=>!prev.compoundLibraries.some(l=>l.id===x.libraryId&&l.programmeId===id)),libraryVersions:prev.libraryVersions.filter(x=>!prev.compoundLibraries.some(l=>l.id===x.libraryId&&l.programmeId===id)),auditEvents:[event,...prev.auditEvents]}}if(key==="organisationMembers"){const removed=prev.organisationMembers.find(x=>x.id===id);if(!removed)return prev;const event:AuditEvent={id:makeId(),entityType:"organisation_member",entityId:id,action:"deleted",actor:"Local workspace user",occurredAt:new Date().toISOString(),summary:"Organisation member removed from the local prototype. Their programme assignments were also removed.",beforeSnapshot:JSON.stringify(removed),source:"workspace"};return {...prev,organisationMembers:prev.organisationMembers.filter(x=>x.id!==id),programmeAssignments:prev.programmeAssignments.filter(x=>x.memberId!==id),auditEvents:[event,...prev.auditEvents]}};if(key==="targets"){const removed=prev.targets.find(x=>x.id===id);if(!removed)return prev;const event:AuditEvent={id:makeId(),entityType:"targets",entityId:id,action:"deleted",actor:"Local workspace user",occurredAt:new Date().toISOString(),summary:"Target deleted. Linked screening jobs and evidence relationships were also removed.",beforeSnapshot:JSON.stringify(removed),source:"workspace"};return {...prev,targets:prev.targets.filter(x=>x.id!==id),screenJobs:prev.screenJobs.filter(x=>x.targetId!==id),evidenceLinks:prev.evidenceLinks.filter(x=>!(x.sourceType==="target"&&x.sourceId===id)&&!(x.targetType==="target"&&x.targetId===id)),auditEvents:[event,...prev.auditEvents]}};if(key==="compoundLibraries"){const removed=prev.compoundLibraries.find(x=>x.id===id);if(!removed)return prev;const event:AuditEvent={id:makeId(),entityType:"compoundLibraries",entityId:id,action:"deleted",actor:"Local workspace user",occurredAt:new Date().toISOString(),summary:"Compound library deleted. Its membership and version records were also removed.",beforeSnapshot:JSON.stringify(removed),source:"workspace"};return {...prev,compoundLibraries:prev.compoundLibraries.filter(x=>x.id!==id),libraryMembers:prev.libraryMembers.filter(x=>x.libraryId!==id),libraryVersions:prev.libraryVersions.filter(x=>x.libraryId!==id),auditEvents:[event,...prev.auditEvents]}};if(key==="compounds"){const removed=prev.compounds.find(x=>x.id===id);if(!removed)return prev;const event:AuditEvent={id:makeId(),entityType:"compounds",entityId:id,action:"deleted",actor:"Local workspace user",occurredAt:new Date().toISOString(),summary:"Compound deleted. Linked assessments, molecular analyses, library memberships and evidence relationships were also removed.",beforeSnapshot:JSON.stringify(removed),source:"workspace"};return {...prev,compounds:prev.compounds.filter(x=>x.id!==id),candidateAssessments:prev.candidateAssessments.filter(x=>x.compoundId!==id),evidenceLinks:prev.evidenceLinks.filter(x=>!(x.sourceType==="compound"&&x.sourceId===id)&&!(x.targetType==="compound"&&x.targetId===id)),molecularAnalyses:prev.molecularAnalyses.filter(x=>x.compoundId!==id),libraryMembers:prev.libraryMembers.filter(x=>x.compoundId!==id),auditEvents:[event,...prev.auditEvents]}};const entityType=({evidence:"evidence",experiments:"experiment",assayObservations:"assay_observation",screenJobs:"screen_job",candidateAssessments:"candidate_assessment"} as Record<string,string>)[key];const evidenceLinks=entityType?prev.evidenceLinks.filter(x=>!(x.sourceType===entityType&&x.sourceId===id)&&!(x.targetType===entityType&&x.targetId===id)):prev.evidenceLinks;const removed=(prev[key] as Array<{id:string}>).find(item=>item.id===id);const next={...prev,[key]:prev[key].filter(item=>item.id!==id),evidenceLinks};if(!removed||key==="auditEvents")return next;const event:AuditEvent={id:makeId(),entityType:String(key),entityId:id,action:"deleted",actor:"Local workspace user",occurredAt:new Date().toISOString(),summary:"Record deleted from the local workspace. Related cascading deletions may also have occurred.",beforeSnapshot:JSON.stringify(removed),source:"workspace"};return {...next,auditEvents:[event,...prev.auditEvents]};}),importData:(value)=>{const candidate=value&&typeof value==="object"&&"data"in value?(value as {data:unknown}).data:value;if(!validStore(candidate))return {ok:false,message:"This file is not a valid MARKOS BIO workspace export."};const imported={...empty,...candidate} as Store;const event:AuditEvent={id:makeId(),entityType:"workspace",entityId:"workspace",action:"imported",actor:"Local workspace user",occurredAt:new Date().toISOString(),summary:"Workspace data imported. Imported audit history is retained as supplied; this event marks the import boundary.",source:"import",afterSnapshot:JSON.stringify({recordCounts:Object.fromEntries(keys.map(key=>[key,imported[key].length]))})};setData({...imported,auditEvents:[event,...(imported.auditEvents||[])]});return {ok:true,message:"Workspace data imported successfully."};}}),[data,ready]);
 return <Context.Provider value={{...value,syncState,syncMessage}}><div data-workspace-sync={syncState} className="fixed bottom-2 right-2 z-[100] max-w-[min(92vw,420px)] rounded-md border border-slate-700 bg-slate-950/95 px-3 py-2 text-[11px] text-slate-200 shadow-lg"><span className="font-semibold">{syncState==="synced"?"Supabase synced":syncState==="saving"?"Saving to Supabase":syncState==="loading"?"Connecting to Supabase":"Supabase sync issue"}</span><span className="ml-2 text-slate-400">{syncMessage}</span></div>{children}</Context.Provider>;
}
export function useDemo(){const value=useContext(Context);if(!value)throw new Error("useDemo must be used within DemoProvider");return value;}
export function makeId(){return typeof crypto!=="undefined"&&"randomUUID"in crypto?crypto.randomUUID():String(Date.now())+Math.random().toString(36).slice(2);}
