"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { Activity, ArrowUpRight, Atom, Beaker, BookOpen, Boxes, BrainCircuit, ChevronDown, CircleHelp, FlaskConical, FolderKanban, LayoutDashboard, LockKeyhole, Search, Settings2, ShieldCheck, Sparkles, Target, Workflow } from "lucide-react";

const navigation = [
  { label: "Overview", icon: LayoutDashboard }, { label: "Programmes", icon: FolderKanban },
  { label: "Targets", icon: Target }, { label: "Compounds", icon: Atom },
  { label: "Screening", icon: BrainCircuit }, { label: "Experiments", icon: FlaskConical },
  { label: "Research library", icon: BookOpen }
];
const capabilities = [
  { title: "Target intelligence", detail: "Curate disease biology, target rationale and supporting evidence.", icon: Target, phase: "Foundation" },
  { title: "Molecular registry", detail: "Track structures, identifiers, provenance and molecular properties.", icon: Atom, phase: "Foundation" },
  { title: "Virtual screening", detail: "Orchestrate reproducible computational screening workflows.", icon: BrainCircuit, phase: "Planned" },
  { title: "Experimental evidence", detail: "Connect protocols, assay results and candidate decisions.", icon: Beaker, phase: "Planned" }
];

export default function Home() {
  const [active, setActive] = useState("Overview");
  const [query, setQuery] = useState("");
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const filtered = useMemo(() => capabilities.filter((item) => (item.title + " " + item.detail).toLowerCase().includes(query.toLowerCase())), [query]);
  const current = active === "Overview";
  return <main className="shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark"><Atom size={23}/></div><div><div className="brand-name">MARKOS <span>BIO</span></div><div className="brand-sub">DISCOVERY OS</div></div></div>
      <div className="workspace-label">WORKSPACE</div>
      <button className="workspace-switch" onClick={() => setWorkspaceOpen(!workspaceOpen)}><span className="workspace-avatar">M</span><span className="workspace-copy"><b>MARKOS BIO</b><small>Research workspace</small></span><ChevronDown size={15}/></button>
      {workspaceOpen && <div className="workspace-menu">Research workspace<small>Organisation membership and workspace settings will be enabled with authentication.</small></div>}
      <div className="nav-label">DISCOVERY</div>
      <nav className="navigation">{navigation.map(({label,icon:Icon}) => label==="Programmes" || label==="Targets" ? <Link key={label} href={label==="Programmes"?"/programmes":"/targets"} className={active===label?"nav-item active":"nav-item"} onClick={()=>setActive(label)}><Icon size={17}/><span>{label}</span></Link> : <button key={label} className={active===label?"nav-item active":"nav-item"} onClick={()=>setActive(label)}><Icon size={17}/><span>{label}</span>{label==="Screening"&&<span className="nav-soon">SOON</span>}</button>)}</nav>
      <div className="sidebar-bottom"><div className="secure-note"><ShieldCheck size={16}/><span><b>Evidence-first workspace</b><small>Research claims stay traceable.</small></span></div><button className="nav-item"><Settings2 size={17}/><span>Settings</span></button><button className="nav-item"><CircleHelp size={17}/><span>Help & documentation</span></button><div className="sidebar-foot">MARKOS BIO · PRIVATE WORKSPACE<br/>BUILD 0.1.0 · FOUNDATION</div></div>
    </aside>
    <section className="main-panel">
      <header className="topbar"><div className="breadcrumbs">Workspace <span>/</span> <b>{active}</b></div><div className="top-actions"><div className="system-status"><i/> DEVELOPMENT ENVIRONMENT</div><button className="icon-button" aria-label="Activity"><Activity size={18}/></button><Link href="/login" className="login-link">Sign in</Link><div className="user-avatar">MB</div></div></header>
      <div className="content">
        <div className="welcome-row"><div><div className="eyebrow"><Sparkles size={13}/> RESEARCH OPERATIONS PLATFORM</div><h1>{current?"Discovery, with evidence at every step.":active}</h1><p className="intro">{current?"A connected environment for turning biological questions into testable therapeutic hypotheses.":"Your "+active.toLowerCase()+" workspace. Its data model and workflows are being established in stages."}</p></div><div className="date-chip"><Activity size={15}/> DEVELOPMENT BUILD</div></div>
        <div className="notice"><div className="notice-icon"><LockKeyhole size={17}/></div><div><b>Research workspace foundation</b><p>No real screening, docking, assay or AI-generated scientific results are represented in this development environment.</p></div><span className="notice-tag">PHASE 01</span></div>
        <div className="section-heading"><div><h2>Discovery workspace</h2><p>Core capabilities being assembled for the research lifecycle.</p></div><div className="search-box"><Search size={15}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Find a capability..."/></div></div>
        <div className="work-grid">{filtered.map(({title,detail,icon:Icon,phase})=><article className="work-card" key={title}><div className="card-top"><div className="cap-icon"><Icon size={19}/></div><span className={phase==="Foundation"?"status status-live":"status"}>{phase}</span></div><h3>{title}</h3><p>{detail}</p><div className="card-foot"><span>0 records</span><ArrowUpRight size={16}/></div></article>)}</div>
        <div className="lower-grid">
          <section className="panel-card"><div className="panel-head"><div><h2>Programme portfolio</h2><p>Therapeutic discovery initiatives</p></div><span className="count-pill">0 ACTIVE</span></div><div className="empty-state"><div className="empty-icon"><Boxes size={22}/></div><b>No programmes created yet</b><p>Start by defining a disease area, research question and evidence plan.</p><Link className="primary-button" href="/programmes">Explore programmes <ArrowUpRight size={15}/></Link></div></section>
          <section className="panel-card"><div className="panel-head"><div><h2>Research integrity</h2><p>Principles built into the platform</p></div><ShieldCheck size={18} className="muted-icon"/></div><div className="integrity-list"><div><ShieldCheck size={16}/><span><b>Evidence provenance</b><small>Sources and methods recorded alongside data.</small></span></div><div><Workflow size={16}/><span><b>Reproducible workflows</b><small>Versioned inputs, parameters and outputs.</small></span></div><div><LockKeyhole size={16}/><span><b>Confidential by design</b><small>Programme-level access boundaries.</small></span></div></div></section>
        </div>
        <footer className="footer"><span>© 2026 MARKOS BIO</span><span>DISCOVERY OS <i/> BUILT FOR RIGOROUS RESEARCH</span></footer>
      </div>
    </section>
  </main>;
}
