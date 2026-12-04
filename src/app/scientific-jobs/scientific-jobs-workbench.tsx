"use client";

import { useState, useTransition } from "react";
import {
  cancelScientificEngineJob, createScientificEngineJob,
  listScientificEngineJobEvents, listScientificEngineJobArtifacts,
  getScientificArtifactDownloadUrl, type ScientificEngineKey
} from "@/app/actions/scientific-engine-jobs";

type Job = {
  id: string; engine_key: string; status: string; created_at: string;
  programme_id?: string | null; progress_percent?: number | null;
  progress_message?: string | null; failure_reason?: string | null;
  attempt_count?: number; max_attempts?: number;
};
type Event = { id: string; event_type: string; from_status?: string | null;
  to_status?: string | null; details?: Record<string, unknown>; occurred_at: string };
type Artifact = { id: string; label: string; artifact_type: string; checksum_sha256?: string | null; mime_type?: string | null; file_size_bytes?: number | null };

const engines: {value: ScientificEngineKey; label: string; description: string}[] = [
  {value:"alphafold_retrieval",label:"AlphaFold DB retrieval",description:"Retrieve existing UniProt-linked models."},
  {value:"ligand_preparation",label:"RDKit ligand analysis",description:"Descriptors and a 3D MolBlock conformer, not PDBQT."},
  {value:"autodock_vina",label:"AutoDock Vina",description:"Requires prepared receptor and ligand PDBQT."},
  {value:"protein_structure_prediction",label:"ESMFold de novo structure prediction",description:"Predicts protein coordinates from an amino-acid sequence through the public ESM Atlas inference service (maximum 400 aa)."},
  {value:"iedb_bcell",label:"IEDB linear B-cell epitope prediction",description:"Runs BepiPred residue-level scoring and identifies contiguous candidate regions."},
  {value:"iedb_processing",label:"IEDB MHC-I antigen processing",description:"Predicts antigen processing and MHC-I presentation components for a selected allele and peptide length."},
  {value:"iedb_mhcnp",label:"IEDB MHC-NP naturally processed ligands",description:"Predicts naturally processed MHC-I ligand candidates using the documented MHC-NP method and supported allele set."},
  {value:"molecular_dynamics",label:"OpenMM molecular dynamics",description:"Runs on the CPU worker from pre-parameterised Amber prmtop/inpcrd inputs. Base64 inputs must fit the 512 KB job metadata limit; larger systems need private artifact upload support."},
  {value:"iedb_mhc",label:"IEDB MHC analysis",description:"Use the dedicated IEDB workspace for live submissions."},
  {value:"epitope_assessment",label:"Epitope assessment",description:"External method adapter required."},
  {value:"population_coverage",label:"Population coverage estimate",description:"Calculates an explicit Hardy-Weinberg independent-locus estimate from supplied population HLA allele frequencies. Not the official IEDB method."},
  {value:"other",label:"Other scientific job",description:"For a documented specialist engine."}
];

type AssociationData={programmes:{id:string;name:string}[];projects:{id:string;title:string;programme_id:string|null}[];workflows:{id:string;project_id:string;template_key:string;template_version:number}[];steps:{id:string;title:string;step_key:string;workflow_instance_id:string;status:string}[]};
export default function ScientificJobsWorkbench({initialJobs,associations}:{initialJobs:Job[];associations:AssociationData}) {
  const [jobs,setJobs]=useState(initialJobs);
  const [engine,setEngine]=useState<ScientificEngineKey>("alphafold_retrieval");
  const [snapshot,setSnapshot]=useState('{"accession":"P04637"}');
  const [amberTopologyFile,setAmberTopologyFile]=useState<File|null>(null);
  const [amberCoordinatesFile,setAmberCoordinatesFile]=useState<File|null>(null);
  const [demoLoading,setDemoLoading]=useState(false);
  const [parameters,setParameters]=useState("{}");
  const [programmeId,setProgrammeId]=useState("");
  const [projectId,setProjectId]=useState("");
  const [workflowStepId,setWorkflowStepId]=useState("");
  const [message,setMessage]=useState("");
  const [events,setEvents]=useState<Record<string,Event[]>>({});
  const [artifacts,setArtifacts]=useState<Record<string,Artifact[]>>({});
  const [expanded,setExpanded]=useState<string|null>(null);
  const [artifactJob,setArtifactJob]=useState<string|null>(null);
  const [busy,startTransition]=useTransition();

  async function fileToBase64(file:File) {
    const bytes=new Uint8Array(await file.arrayBuffer());
    let binary="";
    for(let offset=0;offset<bytes.length;offset+=0x8000) {
      binary+=String.fromCharCode(...bytes.subarray(offset,offset+0x8000));
    }
    return btoa(binary);
  }

  async function loadOpenMMDemo() {
    setMessage("");setDemoLoading(true);
    try {
      const base="https://raw.githubusercontent.com/openmm/openmm/f55855697304732c9c36b7e2e3e9779a88135874/wrappers/python/tests/systems/";
      const [topologyResponse,coordinatesResponse]=await Promise.all([fetch(base+"alanine-dipeptide-implicit.prmtop"),fetch(base+"alanine-dipeptide-implicit.inpcrd")]);
      if(!topologyResponse.ok||!coordinatesResponse.ok)throw new Error("Could not retrieve the public OpenMM example files.");
      const [topology,coordinates]=await Promise.all([topologyResponse.blob(),coordinatesResponse.blob()]);
      setAmberTopologyFile(new File([topology],"alanine-dipeptide-implicit.prmtop"));
      setAmberCoordinatesFile(new File([coordinates],"alanine-dipeptide-implicit.inpcrd"));
      setMessage("Loaded the public OpenMM alanine-dipeptide implicit-solvent test system. This is a small software demonstration, not a therapeutic target.");
    } catch(error) { setMessage(error instanceof Error?error.message:"Could not load the public OpenMM demonstration."); }
    finally { setDemoLoading(false); }
  }

  async function submit() {
    setMessage("");
    let parsedSnapshot: Record<string,unknown>, parsedParameters: Record<string,unknown>;
    try {
      parsedSnapshot=JSON.parse(snapshot);
      parsedParameters=JSON.parse(parameters);
      if(!parsedSnapshot || Array.isArray(parsedSnapshot) || typeof parsedSnapshot!=="object") throw new Error();
      if(!parsedParameters || Array.isArray(parsedParameters) || typeof parsedParameters!=="object") throw new Error();
    } catch { setMessage("Input snapshot and parameters must each be valid JSON objects."); return; }
    if(engine==="molecular_dynamics") {
      if(!amberTopologyFile||!amberCoordinatesFile) {
        setMessage("Select both a prepared Amber prmtop topology file and its matching inpcrd coordinates file.");
        return;
      }
      try {
        const [topology,coordinates]=await Promise.all([
          fileToBase64(amberTopologyFile),fileToBase64(amberCoordinatesFile)
        ]);
        parsedSnapshot={
          amber_prmtop_base64:topology,
          amber_inpcrd_base64:coordinates,
          source_filenames:{
            amber_prmtop:amberTopologyFile.name,
            amber_inpcrd:amberCoordinatesFile.name
          }
        };
        if(new TextEncoder().encode(JSON.stringify(parsedSnapshot)).byteLength>512*1024) {
          setMessage("These prepared files exceed the current 512 KB job-input limit. Large-file private artefact upload is not yet connected.");
          return;
        }
      } catch {
        setMessage("Could not read the selected Amber input files.");
        return;
      }
    }
    startTransition(async()=>{
      const result=await createScientificEngineJob({
        engineKey:engine, inputSnapshot:parsedSnapshot, parameters:parsedParameters,
        programmeId:programmeId.trim()||undefined,
        projectId:projectId.trim()||undefined,
        workflowStepId:workflowStepId.trim()||undefined
      });
      if(!result.ok){setMessage(result.message ?? "Could not complete the requested action.");return;}
      setJobs(current=>[result.job as Job,...current]);
      setMessage("Job added to the scientific execution ledger. It will run only when a worker supports this engine is deployed and connected.");
      if(engine==="molecular_dynamics"){setAmberTopologyFile(null);setAmberCoordinatesFile(null);}
    });
  }

  function toggleEvents(id:string) {
    if(expanded===id){setExpanded(null);return;}
    setExpanded(id);
    if(events[id]) return;
    startTransition(async()=>{
      const result=await listScientificEngineJobEvents(id);
      if(result.ok)setEvents(current=>({...current,[id]:result.events as Event[]}));
      else setMessage(result.message ?? "Could not load the requested records.");
    });
  }

  function toggleArtifacts(id:string) {
    if(artifactJob===id){setArtifactJob(null);return;}
    setArtifactJob(id);
    if(artifacts[id]) return;
    startTransition(async()=>{
      const result=await listScientificEngineJobArtifacts(id);
      if(result.ok)setArtifacts(current=>({...current,[id]:result.artifacts as Artifact[]}));
      else setMessage(result.message ?? "Could not complete the requested action.");
    });
  }

  function downloadArtifact(id:string) {
    startTransition(async()=>{
      const result=await getScientificArtifactDownloadUrl(id);
      if(result.ok) window.open(result.url,"_blank","noopener,noreferrer");
      else setMessage(result.message ?? "Could not complete the requested action.");
    });
  }

  function cancel(id:string) {
    startTransition(async()=>{
      const result=await cancelScientificEngineJob(id);
      if(!result.ok){setMessage(result.message ?? "Could not complete the requested action.");return;}
      setJobs(current=>current.map(job=>job.id===id?{...job,status:"cancelled"}:job));
    });
  }

  const selected=engines.find(item=>item.value===engine)!;
  return <main style={{maxWidth:1180,margin:"0 auto",padding:"28px 20px",color:"var(--foreground)"}}>
    <header style={{marginBottom:24}}>
      <small style={{letterSpacing:2,opacity:.65}}>MARKOS BIO / EXECUTION CONTROL</small>
      <h1 style={{fontSize:32,margin:"8px 0"}}>Scientific job ledger</h1>
      <p style={{maxWidth:800,opacity:.75}}>Submit traceable engine jobs, inspect lifecycle events and review outputs. A queued job is not evidence that a scientific engine has run.</p>
    </header>

    <section style={{border:"1px solid var(--border)",borderRadius:14,padding:18,marginBottom:24}}>
      <h2 style={{fontSize:19,marginTop:0}}>Create a scientific job</h2>
      <label style={{display:"grid",gap:6,marginBottom:12}}>Engine
        <select value={engine} onChange={e=>{const next=e.target.value as ScientificEngineKey;setEngine(next);setSnapshot(next==="alphafold_retrieval"?'{"accession":"P04637"}':next==="ligand_preparation"?'{"smiles":"CCO"}':next==="protein_structure_prediction"?'{"sequence":"MKWVTFISLLFLFSSAYS"}':next==="iedb_bcell"?'{"sequence":"MKWVTFISLLFLFSSAYS"}':next==="iedb_processing"?'{"sequence":"MKWVTFISLLFLFSSAYS","allele":"HLA-A*02:01"}':next==="iedb_mhcnp"?'{"sequence":"MKWVTFISLLFLFSSAYS","allele":"HLA-A*02:01"}':next==="population_coverage"?'{"frequency_source":"Replace with the source and version of your HLA frequency dataset","epitopes":[{"sequence":"PEPTIDE01","alleles":["HLA-A*02:01","HLA-B*07:02"]}],"populations":[{"name":"Example population","allele_frequencies":{"HLA-A*02:01":0.2,"HLA-B*07:02":0.1}}]}':"{}");setAmberTopologyFile(null);setAmberCoordinatesFile(null);setParameters(next==="molecular_dynamics"?'{"production_steps":5000,"equilibration_steps":1000,"report_interval":100,"timestep_fs":2,"temperature_k":300}':"{}");}}>
          {engines.map(item=><option key={item.value} value={item.value}>{item.label}</option>)}
        </select>
      </label>
      <p style={{fontSize:13,opacity:.7,marginTop:-4}}>{selected.description}</p>
      <label style={{display:"grid",gap:6,marginBottom:12}}>Discovery programme (optional)
        <select value={programmeId} onChange={e=>{setProgrammeId(e.target.value);setProjectId("");setWorkflowStepId("");}}>
          <option value="">No programme link</option>{associations.programmes.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
      <label style={{display:"grid",gap:6,marginBottom:12}}>Research project (optional)
        <select value={projectId} onChange={e=>{setProjectId(e.target.value);setWorkflowStepId("");}}>
          <option value="">No project link</option>{associations.projects.filter(item=>!programmeId||item.programme_id===programmeId).map(item=><option key={item.id} value={item.id}>{item.title}</option>)}
        </select>
      </label>
      <label style={{display:"grid",gap:6,marginBottom:12}}>Workflow step (optional)
        <select value={workflowStepId} onChange={e=>setWorkflowStepId(e.target.value)} disabled={!projectId}>
          <option value="">No workflow step link</option>{associations.steps.filter(step=>associations.workflows.some(w=>w.id===step.workflow_instance_id&&w.project_id===projectId)).map(step=><option key={step.id} value={step.id}>{step.title} · {step.status.replaceAll("_"," ")}</option>)}
        </select>
      </label>
      {engine==="molecular_dynamics"?<>
        <button type="button" onClick={()=>void loadOpenMMDemo()} disabled={demoLoading||busy} style={{marginBottom:12}}>{demoLoading?"Loading example system…":"Load small OpenMM demonstration system"}</button>
        <p style={{fontSize:12,opacity:.75}}>Public benchmark input: alanine dipeptide in implicit solvent, from the OpenMM test suite. Use it to verify the execution path, not as evidence about a disease target or drug candidate.</p>
        <div style={{display:"grid",gap:6,marginBottom:12}}>
          <label>Prepared Amber topology (.prmtop / .parm7)
            <input type="file" accept=".prmtop,.parm7" onChange={e=>setAmberTopologyFile(e.target.files?.[0]??null)}/>
          </label>
          <small style={{opacity:.7}}>{amberTopologyFile?amberTopologyFile.name:"Choose the parameterised topology file."}</small>
        </div>
        <div style={{display:"grid",gap:6,marginBottom:12}}>
          <label>Matching Amber coordinates (.inpcrd / .rst7)
            <input type="file" accept=".inpcrd,.rst7" onChange={e=>setAmberCoordinatesFile(e.target.files?.[0]??null)}/>
          </label>
          <small style={{opacity:.7}}>{amberCoordinatesFile?amberCoordinatesFile.name:"Choose coordinates generated for the same topology."}</small>
        </div>
        <p style={{fontSize:12,opacity:.75}}>Both files must describe the same fully parameterised system. MARKOS BIO does not currently prepare ligands, add missing atoms, choose force fields or generate Amber files. Combined encoded input is limited to 512 KB.</p>
      </>:<label style={{display:"grid",gap:6,marginBottom:12}}>Input snapshot (JSON)
        <textarea value={snapshot} onChange={e=>setSnapshot(e.target.value)} rows={5} spellCheck={false} style={{fontFamily:"monospace"}}/>
      </label>}
      <label style={{display:"grid",gap:6,marginBottom:12}}>Engine parameters (JSON)
        <textarea value={parameters} onChange={e=>setParameters(e.target.value)} rows={3} spellCheck={false} style={{fontFamily:"monospace"}}/>
      </label>
      <button disabled={busy} onClick={submit} style={{padding:"10px 16px"}}>{busy?"Submitting…":"Add to execution queue"}</button>
      {message&&<p role="status" style={{fontSize:13,marginBottom:0}}>{message}</p>}
    </section>

    <section>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"baseline",gap:12,flexWrap:"wrap"}}>
        <h2 style={{fontSize:20}}>Recent jobs</h2><span style={{fontSize:12,opacity:.65}}>Latest 100 · organisation scoped</span>
      </div>
      {!jobs.length?<p style={{opacity:.7}}>No scientific jobs have been recorded in this workspace yet.</p>:
      <div style={{display:"grid",gap:10}}>
        {jobs.map(job=><article key={job.id} style={{border:"1px solid var(--border)",borderRadius:12,padding:14}}>
          <div style={{display:"flex",justifyContent:"space-between",gap:12,flexWrap:"wrap"}}>
            <div><b>{engines.find(item=>item.value===job.engine_key)?.label??job.engine_key}</b>
              <div style={{fontSize:12,opacity:.65,marginTop:4}}>{job.id}</div>
              <div style={{fontSize:12,opacity:.65}}>{new Date(job.created_at).toLocaleString()}</div>
            </div>
            <span style={{fontSize:12,border:"1px solid var(--border)",borderRadius:20,padding:"4px 10px",height:"fit-content"}}>{job.status.replaceAll("_"," ")}</span>
          </div>
          {job.progress_percent!==null&&job.progress_percent!==undefined&&<div style={{marginTop:10,fontSize:12}}>{job.progress_percent}% · {job.progress_message??"Progress reported"}</div>}
          <div style={{fontSize:12,opacity:.7,marginTop:6}}>Attempt {job.attempt_count??0} / {job.max_attempts??3}</div>
          {job.failure_reason&&<p style={{fontSize:13,color:"var(--destructive)"}}>{job.failure_reason}</p>}
          <div style={{display:"flex",gap:14,marginTop:10,flexWrap:"wrap"}}>
            <button onClick={()=>toggleEvents(job.id)} disabled={busy} style={{fontSize:12}}>{expanded===job.id?"Hide event history":"View event history"}</button>
            <button onClick={()=>toggleArtifacts(job.id)} disabled={busy} style={{fontSize:12}}>{artifactJob===job.id?"Hide outputs":"View outputs"}</button>
            {["queued","submitted"].includes(job.status)&&<button onClick={()=>cancel(job.id)} disabled={busy} style={{fontSize:12}}>Cancel job</button>}
          </div>
          {expanded===job.id&&<div style={{marginTop:12,paddingTop:10,borderTop:"1px solid var(--border)"}}>
            {(events[job.id]??[]).map(event=><div key={event.id} style={{fontSize:12,padding:"6px 0"}}>
              <b>{event.event_type.replaceAll("_"," ")}</b> · {new Date(event.occurred_at).toLocaleString()}
              {event.from_status&&<span> · {event.from_status} → {event.to_status}</span>}
            </div>)}
            {!events[job.id]?.length&&<p style={{fontSize:12,opacity:.65}}>No events returned.</p>}
          </div>}
          {artifactJob===job.id&&<div style={{marginTop:12,paddingTop:10,borderTop:"1px solid var(--border)"}}>
            {(artifacts[job.id]??[]).map(file=><div key={file.id} style={{display:"flex",justifyContent:"space-between",gap:10,flexWrap:"wrap",fontSize:12,padding:"6px 0"}}>
              <span><b>{file.label}</b> · {file.artifact_type.replaceAll("_"," ")} · {file.file_size_bytes??0} bytes</span>
              <button onClick={()=>downloadArtifact(file.id)} disabled={busy}>Secure download</button>
            </div>)}
            {!artifacts[job.id]?.length&&<p style={{fontSize:12,opacity:.65}}>No stored outputs are registered for this job.</p>}
          </div>}
        </article>)}
      </div>}
    </section>
    <p style={{fontSize:12,opacity:.6,marginTop:24}}>Research outputs remain computational or database-derived evidence. De novo GPU prediction, MD, and wet-lab experiments require separately provisioned and validated resources.</p>
  </main>;
}
