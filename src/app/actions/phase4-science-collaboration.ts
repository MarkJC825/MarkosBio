"use server";
import {createHash,randomBytes} from "node:crypto";
import {revalidatePath} from "next/cache";
import {createClient} from "@/lib/supabase/server";

async function workspace(){const db:any=await createClient();const {data:{user},error}=await db.auth.getUser();if(error||!user)return{error:"Authentication required." as const};const {data:members,error:me}=await db.from("organisation_memberships").select("organisation_id,role").eq("user_id",user.id);if(me||!members?.length)return{error:"No workspace access." as const};if(members.length!==1)return{error:"Select one active workspace." as const};return{db,user,org:String(members[0].organisation_id),role:String(members[0].role)};}
const privileged=["owner","admin","principal_investigator"];
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function calculatePoseInteractions(input:{screeningJobId:string;compoundId?:string|null;targetId?:string|null;poseArtifactId?:string|null;ligandPdbqt:string;receptorPdb:string}){
 const c=await workspace();if("error"in c)return{ok:false as const,message:c.error};
 if(!uuid.test(input.screeningJobId)||input.ligandPdbqt.length>2_000_000||input.receptorPdb.length>12_000_000)return{ok:false as const,message:"Invalid job ID or structure file exceeds the size limit."};
 const atom=(line:string,format:"pdb"|"pdbqt")=>{if(!(line.startsWith("ATOM")||line.startsWith("HETATM")))return null;const x=Number(line.slice(30,38)),y=Number(line.slice(38,46)),z=Number(line.slice(46,54));if(![x,y,z].every(Number.isFinite))return null;const element=(line.slice(76,78).trim()||line.trim().split(/\\s+/).at(-1)||"").replace(/[^A-Za-z]/g,"").toUpperCase();const residue=line.slice(17,20).trim(),chain=line.slice(21,22).trim(),residueNumber=line.slice(22,26).trim(),atomName=line.slice(12,16).trim();return{x,y,z,element,residue,chain,residueNumber,atomName};};
 const ligand=input.ligandPdbqt.split(/\\r?\\n/).map((l:string)=>atom(l,"pdbqt")).filter(Boolean) as NonNullable<ReturnType<typeof atom>>[];
 const receptor=input.receptorPdb.split(/\\r?\\n/).map((l:string)=>atom(l,"pdb")).filter(Boolean) as NonNullable<ReturnType<typeof atom>>[];
 if(!ligand.length||!receptor.length)return{ok:false as const,message:"Could not parse ligand pose and receptor PDB coordinates."};
 const found=new Map<string,{residue:string;chain:string;residueNumber:string;distance:number;kind:string;ligandAtom:string;proteinAtom:string}>();
 let min=Infinity;
 for(const l of ligand){for(const p of receptor){const dx=l.x-p.x,dy=l.y-p.y,dz=l.z-p.z,d=Math.sqrt(dx*dx+dy*dy+dz*dz);if(d<min)min=d;if(d>=4)continue;const key=[p.chain,p.residue,p.residueNumber].join(":");const polar=["N","O","S"].includes(l.element)&&["N","O","S"].includes(p.element);const hydrophobic=["C","S"].includes(l.element)&&["C","S"].includes(p.element);const kind=polar?"potential_polar_contact":hydrophobic?"hydrophobic_contact":"close_contact";const prev=found.get(key);if(!prev||d<prev.distance)found.set(key,{residue:p.residue,chain:p.chain,residueNumber:p.residueNumber,distance:Number(d.toFixed(3)),kind,ligandAtom:l.atomName,proteinAtom:p.atomName});}}
 const interactions=[...found.values()].sort((a,b)=>a.distance-b.distance);
 const {data,error}=await c.db.from("screening_interaction_summaries").insert({organisation_id:c.org,screening_job_id:input.screeningJobId,compound_id:input.compoundId||null,target_id:input.targetId||null,pose_artifact_id:input.poseArtifactId||null,analysis_engine:"markos-coordinate-contact",engine_version:"1.0.0",interactions,minimum_contact_distance_angstrom:Number.isFinite(min)?Number(min.toFixed(3)):null,cutoff_angstrom:4,analysis_status:"completed",limitations:"Geometric contact heuristic only. Polar contacts are not chemically validated hydrogen bonds; protonation, donor/acceptor typing and solvent are not modelled.",created_by:c.user.id}).select("id,interactions,minimum_contact_distance_angstrom,analysis_status,limitations").single();
 if(error)return{ok:false as const,message:"Could not save interaction analysis."};return{ok:true as const,summary:data};
}

export async function queueOpenMMStabilityCheck(input:{interactionSummaryId:string;screeningJobId:string;poseArtifactId:string;steps?:number;temperatureK?:number}){
 const c=await workspace();if("error"in c)return{ok:false as const,message:c.error};
 if(!uuid.test(input.interactionSummaryId)||!uuid.test(input.screeningJobId)||!uuid.test(input.poseArtifactId))return{ok:false as const,message:"Valid interaction, screening-job and pose artifact IDs are required."};
 const steps=Math.max(1000,Math.min(5_000_000,Math.floor(input.steps??100000)));
 const temperatureK=Math.max(250,Math.min(350,Number(input.temperatureK??300)));
 const {data:summary,error:se}=await c.db.from("screening_interaction_summaries").select("id,organisation_id,screening_job_id,analysis_status").eq("id",input.interactionSummaryId).eq("organisation_id",c.org).maybeSingle();
 if(se||!summary||summary.analysis_status!=="completed"||summary.screening_job_id!==input.screeningJobId)return{ok:false as const,message:"A completed interaction summary for this screening job is required."};
 const {data,error}=await c.db.from("molecular_dynamics_runs").insert({organisation_id:c.org,screening_job_id:input.screeningJobId,interaction_summary_id:summary.id,pose_artifact_id:input.poseArtifactId,engine:"openmm",simulation_parameters:{mode:1,steps,temperature_k:temperatureK,explicit_solvent:true,solvent:"amber14/tip3p.xml",force_field:"amber14-all.xml",requested_by:c.user.id},status:"queued",submitted_by:c.user.id}).select("id,status,simulation_parameters,created_at").single();
 if(error)return{ok:false as const,message:"Could not enqueue the MD stability check."};
 return{ok:true as const,run:data,message:"Queued in the molecular dynamics ledger. Execution requires an OpenMM worker claim; queued status is not a completed simulation."};
}

export async function createProgrammeCollaboratorInvite(input:{programmeId:string;email:string;role:"external_reviewer"|"research_scientist";scope:"read_only"|"read_review";institution?:string}){
 const c=await workspace();if("error"in c)return{ok:false as const,message:c.error};if(!privileged.includes(c.role))return{ok:false as const,message:"Only a Principal Investigator or workspace administrator can invite programme collaborators."};
 if(!uuid.test(input.programmeId))return{ok:false as const,message:"Invalid programme."};
 const email=input.email.trim().toLowerCase();if(!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email))return{ok:false as const,message:"Enter a valid collaborator email."};
 const {data:programme,error:pe}=await c.db.from("programmes").select("id").eq("id",input.programmeId).eq("organisation_id",c.org).maybeSingle();if(pe||!programme)return{ok:false as const,message:"Programme not found in this workspace."};
 const raw=randomBytes(32).toString("hex"),hash=createHash("sha256").update(raw).digest("hex");
 const {data,error}=await c.db.from("programme_collaborator_invitations").insert({organisation_id:c.org,programme_id:input.programmeId,invited_email:email,invited_role:input.role,permission_scope:input.scope,institution_name:input.institution?.trim()||null,invitation_token_hash:hash,status:"pending",invited_by:c.user.id,expires_at:new Date(Date.now()+7*86400000).toISOString()}).select("id,expires_at").single();
 if(error)return{ok:false as const,message:"Could not create collaborator invitation."};
 const origin=process.env.NEXT_PUBLIC_SITE_URL;
 const inviteUrl=origin?new URL("/collaborations/accept",origin).toString()+"?token="+raw:null;
 revalidatePath("/research-activity");
 return{ok:true as const,invitation:data,inviteUrl,token:raw,message:"Invitation created. Share the one-time link securely; it expires in seven days."};
}

export async function acceptProgrammeCollaboratorInvite(token:string){
 const c=await workspace();if("error"in c)return{ok:false as const,message:c.error};
 if(!token||!/^[a-f0-9]{64}$/.test(token))return{ok:false as const,message:"Invalid or expired invitation."};
 const hash=createHash("sha256").update(token).digest("hex");
 const {data:invite,error}=await c.db.from("programme_collaborator_invitations").select("*").eq("invitation_token_hash",hash).eq("status","pending").gt("expires_at",new Date().toISOString()).maybeSingle();
 if(error||!invite)return{ok:false as const,message:"Invitation is invalid, expired or already used."};
 if((c.user.email||"").toLowerCase()!==String(invite.invited_email).toLowerCase())return{ok:false as const,message:"Sign in with the email address that received this invitation."};
 const {error:insertError}=await c.db.from("programme_collaborators").insert({organisation_id:invite.organisation_id,programme_id:invite.programme_id,user_id:c.user.id,collaborator_role:invite.invited_role,permission_scope:invite.permission_scope,institution_name:invite.institution_name,invited_by:invite.invited_by,invitation_id:invite.id});
 if(insertError)return{ok:false as const,message:"Could not accept invitation. It may already have been accepted."};
 const {error:updateError}=await c.db.from("programme_collaborator_invitations").update({status:"accepted",invited_user_id:c.user.id,accepted_at:new Date().toISOString()}).eq("id",invite.id).eq("status","pending");
 if(updateError)return{ok:false as const,message:"Collaborator added, but invitation status update failed. Contact an administrator."};
 return{ok:true as const,message:"Programme invitation accepted."};
}
