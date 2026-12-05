"use client";
import {useEffect,useMemo,useState,type FormEvent} from "react";
import Link from "next/link";
import {ArrowLeft,Users,ShieldCheck,UserPlus,Trash2,LockKeyhole,RefreshCw} from "lucide-react";
import {assignProgrammeMember,getTeamAccessData,removeProgrammeMemberAssignment} from "@/app/actions/team-access";
import {SectionTabs} from "@/components/section-tabs";
import "./memberships.css";

type Member={id:string;user_id:string;role:string;created_at:string};
type Programme={id:string;name:string;disease_area:string;status:string};
type Assignment={id:string;programme_id:string;user_id:string;programme_role:string;created_at:string};
type TeamAccessData={role:string;userId:string;members:Member[];programmes:Programme[];assignments:Assignment[]};
const roles=[
 {name:"Principal Investigator",code:"PI",scope:"Scientific leadership",permissions:"Own programme oversight, approve governance charters and make authorised stage-gate decisions."},
 {name:"Supervisor",code:"SUP",scope:"Scientific review",permissions:"Review assigned programme evidence and provide independent scientific oversight."},
 {name:"Research Scientist",code:"RS",scope:"Research execution",permissions:"Create and maintain research records, experiments and evidence within granted workspace permissions."},
 {name:"Data Steward",code:"DS",scope:"Data integrity",permissions:"Maintain metadata quality, provenance and controlled data practices."},
 {name:"External Reviewer",code:"ER",scope:"Scoped review",permissions:"Review only records explicitly shared or assigned; no default access to unrelated programme data."},
 {name:"Workspace Administrator",code:"ADMIN",scope:"Technical administration",permissions:"Manage workspace membership and technical configuration within administrative policy."}
];
const programmeRoles=["programme_lead","supervisor","research_scientist","data_steward","external_reviewer","read_only"];
const roleLabel=(role:string)=>role.replaceAll("_"," ").replace(/\b\w/g,c=>c.toUpperCase());
export default function MembershipsPage(){
 const [data,setData]=useState<TeamAccessData|null>(null);
 const [error,setError]=useState("");const [notice,setNotice]=useState("");const [loading,setLoading]=useState(true);const [busy,setBusy]=useState(false);
 const [form,setForm]=useState({programmeId:"",userId:"",programmeRole:"research_scientist"});
 const canManage=!!data&&["owner","admin","principal_investigator"].includes(data.role);
 async function load(){setLoading(true);setError("");const r=await getTeamAccessData();if(r.ok){setData(r as TeamAccessData);setForm(v=>({...v,programmeId:v.programmeId||r.programmes[0]?.id||"",userId:v.userId||r.members[0]?.user_id||""}));}else setError(r.message??"Could not load team access records.");setLoading(false);}
 useEffect(()=>{void load();},[]);
 const programmeNames=useMemo(()=>new Map((data?.programmes??[]).map(p=>[p.id,p.name])),[data]);
 const memberIds=useMemo(()=>new Set((data?.members??[]).map(m=>m.user_id)),[data]);
 async function submit(e:FormEvent){e.preventDefault();setBusy(true);setNotice("");const r=await assignProgrammeMember(form);setBusy(false);if(!r.ok){setNotice(r.message??"Assignment could not be saved.");return;}setNotice("Programme assignment saved in Supabase.");await load();}
 async function remove(id:string){setBusy(true);const r=await removeProgrammeMemberAssignment(id);setBusy(false);if(!r.ok){setNotice(r.message??"Assignment could not be removed.");return;}setNotice("Programme assignment removed.");await load();}
 return <main className="mem-page">
  <header><Link href="/"><ArrowLeft size={15}/> Research workspace</Link><span>MARKOS BIO / TEAM & ACCESS</span></header>
  <section className="mem-hero"><small>ORGANISATION MEMBERSHIP · PROGRAMME SCOPE · ROLE POLICY</small><h1>Team & Access Controls</h1><p>Workspace membership and programme assignments are read from Supabase. This page does not create invitations or invent member names: identity is shown as a masked user reference because the authenticated membership table does not expose profile details.</p></section>
  <SectionTabs tabs={[{label:"Members & Programme Assignments",href:"/memberships"},{label:"Roles & Permission Matrix",href:"/governance"}]}/>
  {error&&<section className="mem-warning"><ShieldCheck size={17}/><p>{error}</p></section>}
  {notice&&<section className="mem-note"><p>{notice}</p></section>}
  {loading?<section className="mem-empty">Loading Supabase team records…</section>:data&&<>
   <div className="mem-metrics"><span><Users size={14}/>{data.members.length} workspace members</span><span><LockKeyhole size={14}/>{data.assignments.length} programme assignments</span><span><ShieldCheck size={14}/>Your role: {roleLabel(data.role)}</span></div>
   <section className="mem-section"><div className="mem-head"><div><h2><Users size={17}/> Workspace members</h2><p>Authenticated organisation memberships returned by Supabase RLS.</p></div><button onClick={()=>void load()} disabled={busy}><RefreshCw size={14}/> Refresh</button></div>
    <div className="mem-list">{data.members.length?data.members.map(m=><article key={m.id}><div className="mem-avatar">{m.user_id.slice(0,2).toUpperCase()}</div><div className="mem-person"><b>Member {m.user_id.slice(0,8)}</b><span>{roleLabel(m.role)}</span><small>Member since {new Date(m.created_at).toLocaleDateString()}</small></div><span className="text-xs text-slate-400">{m.user_id===data.userId?"You":""}</span></article>):<div className="mem-empty">No workspace memberships found.</div>}</div>
   </section>
   <section className="mem-section"><div className="mem-head"><div><h2><UserPlus size={17}/> Programme assignments</h2><p>Assign an existing workspace member to a programme with a scoped role.</p></div></div>
    {canManage?<form className="mem-form" onSubmit={submit}>
      <label>Programme<select required value={form.programmeId} onChange={e=>setForm(v=>({...v,programmeId:e.target.value}))}><option value="">Select programme</option>{data.programmes.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <label>Workspace member<select required value={form.userId} onChange={e=>setForm(v=>({...v,userId:e.target.value}))}><option value="">Select member</option>{data.members.map(m=><option key={m.user_id} value={m.user_id}>Member {m.user_id.slice(0,8)} · {roleLabel(m.role)}</option>)}</select></label>
      <label>Programme role<select value={form.programmeRole} onChange={e=>setForm(v=>({...v,programmeRole:e.target.value}))}>{programmeRoles.map(r=><option key={r} value={r}>{roleLabel(r)}</option>)}</select></label>
      <div className="mem-actions"><button type="submit" disabled={busy||!data.programmes.length||!data.members.length}>Save assignment</button></div>
    </form>:<p className="text-sm text-slate-400">Your current workspace role does not permit programme assignment changes.</p>}
    <div className="mem-list">{data.assignments.filter(a=>memberIds.has(a.user_id)).map(a=><article key={a.id}><div className="mem-avatar"><Users size={15}/></div><div className="mem-person"><b>{programmeNames.get(a.programme_id)??"Programme"}</b><span>Member {a.user_id.slice(0,8)} · {roleLabel(a.programme_role)}</span><small>Assigned {new Date(a.created_at).toLocaleDateString()}</small></div>{canManage&&<button className="mem-delete" disabled={busy} onClick={()=>void remove(a.id)} aria-label="Remove programme assignment"><Trash2 size={14}/></button>}</article>)}
    {!data.assignments.length&&<div className="mem-empty">No programme assignments have been recorded.</div>}</div>
   </section>
   <section className="mem-note"><ShieldCheck size={17}/><div><b>Identity and invitation boundary</b><p>Supabase Auth user IDs and organisation role values are the authoritative identity and workspace membership records. Invitations require an authenticated server-side admin invitation flow and are intentionally not simulated here.</p></div></section>
  </>}
 </main>;
}
