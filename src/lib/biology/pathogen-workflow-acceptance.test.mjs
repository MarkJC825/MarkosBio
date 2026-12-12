import test from "node:test";
import assert from "node:assert/strict";
import { runOrganismWorkflow } from "./sequence-intelligence.ts";
import { assessDiscriminatoryLoci } from "./discriminatory-loci.ts";
import { deriveClaimEvidenceStatus } from "./claim-evidence.ts";
import { assessTargetStructureCompatibility } from "./target-structure-compatibility.ts";
import { generateGeneralizedObservations } from "../simulation-engine.ts";
import { fitFourPL } from "../dose-response.ts";
import { validateWorkflowDefinition, evaluateWorkflowReadiness } from "../workflows/engine.mjs";

const organisms = [
  { name:"Bundibugyo ebolavirus", group:"virus", context:{strain:"Bundibugyo",segmentDesignation:"non-segmented"} },
  { name:"Mycobacterium tuberculosis", group:"bacterium", context:{isolate:"H37Rv",assemblyAccession:"GCF_000195955.2"} },
  { name:"Plasmodium falciparum", group:"protozoan", context:{strain:"3D7",lifeStage:"blood"} },
  { name:"Aspergillus fumigatus", group:"fungus", context:{isolate:"Af293",ploidy:"haploid"} },
  { name:"Schistosoma mansoni", group:"helminth", context:{isolate:"Puerto Rican",lifeStage:"adult"} },
];

const stages = [
  { key:"investigation", title:"Programme and investigation", discipline:"research_definition", stepType:"research" },
  { key:"target", title:"Target identification and validation", discipline:"target_biology", stepType:"review", dependsOn:["investigation"] },
  { key:"biological_analysis", title:"Biological and organism analysis", discipline:"biological_intelligence", stepType:"computation", dependsOn:["target"] },
  { key:"compound_selection", title:"Compound or countermeasure selection", discipline:"countermeasure_discovery", stepType:"research", dependsOn:["biological_analysis"] },
  { key:"screening_promotion", title:"Screening and candidate promotion", discipline:"screening", stepType:"computation", dependsOn:["compound_selection"] },
  { key:"candidate_dossier", title:"Candidate dossier and stage-gate", discipline:"research_governance", stepType:"decision", dependsOn:["screening_promotion"] },
];

function runSharedAcceptance(organism) {
  const workflow = runOrganismWorkflow({
    organismGroup:organism.group,
    sequence:"ACGTACGTACGTACGTACGTACGTACGTACGT",
    referenceSequence:"ACGTACGTACGTACGTACGTACGTACGTACGT",
    molecule:"dna",
    strain:organism.context.strain,
    isolate:organism.context.isolate,
    metadata:organism.context,
  });
  const readinessDefinition={schemaVersion:1,steps:stages};
  const validation=validateWorkflowDefinition(readinessDefinition);
  const readiness=evaluateWorkflowReadiness(readinessDefinition,{
    facts:{
      "investigation.defined":true,"target.reviewed":true,"biology.assessed":true,
      "countermeasure.selected":true,"screening.completed":true,"dossier.ratified":true
    },
    stepStates:Object.fromEntries(stages.map(s=>[s.key,"completed"])),
  });
  const loci=["locus_A","locus_B"].map((locus)=>({
    locus,observedSequence:"ACGTACGTACGTACGT",
    references:[
      {accession:"REF-A-"+locus,strainLabel:"reference-A",sequence:"ACGTACGTACGTACGT"},
      {accession:"REF-B-"+locus,strainLabel:"reference-B",sequence:"ACGTACGTACGTTCGT"},
    ],
  }));
  const attribution=assessDiscriminatoryLoci(loci);
  const evidence=deriveClaimEvidenceStatus([
    {reviewer_status:"reviewed",evidence_direction:"supports"},
    {reviewer_status:"reviewed",evidence_direction:"contradicts"},
  ]);
  const structure=assessTargetStructureCompatibility("MKWVTFISLL".repeat(6),"GGGMKWVTFISLL".repeat(6)+"AAA");
  const concentrations=[0.001,0.003,0.01,0.03,0.1,0.3,1,3,10];
  const assignments=concentrations.flatMap((concentration,i)=>[1,2,3].map(replicate=>({
    wellCoordinate:String.fromCharCode(65+Math.floor((i*3+replicate-1)/12))+String((i*3+replicate-1)%12+1),
    sampleId:"fixture-candidate",concentration,concentrationUnit:"µM",replicate,
    compoundId:"fixture-compound",targetId:"fixture-target",
  })));
  const simulated=generateGeneralizedObservations(assignments,{
    model:"4pl_hill",direction:"inhibitory",scale:"normalized_0_100",
    potency:0.1,potencyKind:"IC50",concentrationUnit:"µM",hillSlope:1,
    top:100,bottom:0,cvPercent:0,seed:20261212,endpoint:"% Inhibition",responseUnit:"%",
  },"simulated_tier4_parametric");
  const curve=fitFourPL(simulated.map(x=>({concentration:x.concentration,response:x.value})));
  return {workflow,validation,readiness,attribution,evidence,structure,simulated,curve};
}

test("shared six-stage pathogen research workflow validates for five organism groups",()=>{
 for(const organism of organisms){
  const result=runSharedAcceptance(organism);
  assert.equal(result.workflow.status,"completed",organism.name);
  assert.deepEqual(result.workflow.outputs.contextGaps,[],organism.name);
  assert.equal(result.validation.valid,true,organism.name);
  assert.deepEqual(result.readiness.steps.map(s=>s.status),Array(6).fill("completed"),organism.name);
  assert.equal(result.attribution.locusCount,2,organism.name);
  assert.equal(result.evidence,"mixed",organism.name);
  assert.equal(result.structure.status,"compatible",organism.name);
  assert.equal(result.simulated.length,27,organism.name);
  assert.ok(result.curve.ec50>0&&Number.isFinite(result.curve.r2),organism.name);
 }
});

test("organism-specific context remains explicit without changing shared stages",()=>{
 const virus=runSharedAcceptance(organisms[0]);
 const bacterium=runSharedAcceptance(organisms[1]);
 const protozoan=runSharedAcceptance(organisms[2]);
 const fungus=runSharedAcceptance(organisms[3]);
 const helminth=runSharedAcceptance(organisms[4]);
 assert.equal(virus.workflow.workflowKey,"viral-reference-sequence-assessment");
 assert.equal(bacterium.workflow.workflowKey,"bacterial-isolate-sequence-assessment");
 assert.equal(protozoan.workflow.workflowKey,"protozoan-stage-aware-sequence-assessment");
 assert.equal(fungus.workflow.workflowKey,"fungal-strain-sequence-assessment");
 assert.equal(helminth.workflow.workflowKey,"helminth-stage-aware-sequence-assessment");
 for(const result of [virus,bacterium,protozoan,fungus,helminth]){
  assert.match(result.workflow.outputs.identityInterpretation,/does not independently establish|requires curated/i);
 }
});

test("workflow does not advance when any required stage is missing",()=>{
 const definition={schemaVersion:1,steps:stages};
 const readiness=evaluateWorkflowReadiness(definition,{stepStates:{investigation:"completed"}});
 assert.equal(readiness.steps[0].status,"completed");
 assert.equal(readiness.steps[1].status,"available");
 assert.equal(readiness.steps[2].status,"blocked");
 assert.equal(readiness.steps[3].status,"blocked");
 assert.equal(readiness.steps[4].status,"blocked");
 assert.equal(readiness.steps[5].status,"blocked");
});
