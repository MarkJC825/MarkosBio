-- Preserve replay validation for previously committed fixture assessments that predate source ID pinning.
CREATE OR REPLACE FUNCTION public.commit_screening_candidate_promotion_v2(p_organisation_id uuid, p_run_id uuid, p_result_id uuid, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_run public.batch_screening_runs%rowtype;
 v_result public.batch_screening_results%rowtype;
 v_source_id uuid;
 v_twin_id uuid;
 v_source_layout_id uuid;
 v_twin_layout_id uuid;
 v_curve_id uuid;
 v_candidate_id uuid;
 v_assessment_id uuid;
 v_item jsonb;
 v_observation_id uuid;
 v_observation_ids uuid[] := array[]::uuid[];
 v_count integer:=0;
 v_edge_count integer:=0;
 v_source_well_count integer:=0;
 v_twin_well_count integer:=0;
 v_observation_count integer:=0;
 v_edge_target_type text;
 v_edge_target_id uuid;
 v_edge_org uuid;
 v_created_by uuid;
begin
 perform pg_advisory_xact_lock(hashtextextended(p_organisation_id::text||':'||p_result_id::text,0));
 select * into v_run from public.batch_screening_runs
 where id=p_run_id and organisation_id=p_organisation_id for update;
 if not found or v_run.programme_id is null then raise exception 'Screening run unavailable or programme missing'; end if;
 select * into v_result from public.batch_screening_results
 where id=p_result_id and batch_run_id=p_run_id and organisation_id=p_organisation_id
 and execution_status='completed' and vina_affinity_kcal is not null for update;
 if not found then raise exception 'Completed screening result unavailable'; end if;

 if v_result.promoted_experiment_id is not null or v_result.promoted_candidate_assessment_id is not null then
   if v_result.promoted_experiment_id is null or v_result.promoted_candidate_assessment_id is null then raise exception 'Promotion link is incomplete'; end if;
   select c.id into v_candidate_id from public.scientific_candidates c where c.organisation_id=p_organisation_id and c.target_id=v_run.target_id and c.source_compound_id=v_result.compound_id;
   select e.id into v_source_id from public.experiments e where e.organisation_id=p_organisation_id and e.workspace_mode='live' and e.sample_manifest->>'sourceBatchResultId'=p_result_id::text order by e.created_at asc limit 1;
   select l.id into v_source_layout_id from public.plate_layouts l where l.organisation_id=p_organisation_id and l.experiment_id=v_source_id and l.workspace_mode='live' order by l.created_at asc limit 1;
   select l.id into v_twin_layout_id from public.plate_layouts l where l.organisation_id=p_organisation_id and l.experiment_id=v_result.promoted_experiment_id and l.workspace_mode='sandbox' order by l.created_at asc limit 1;
   select c.id into v_curve_id from public.dose_response_curves c where c.organisation_id=p_organisation_id and c.experiment_id=v_result.promoted_experiment_id and c.provenance_type in ('simulated_tier2_qsar','simulated_tier4_parametric') order by c.created_at desc limit 1;
   select count(*) into v_source_well_count from public.plate_wells w where w.organisation_id=p_organisation_id and w.plate_layout_id=v_source_layout_id;
   select count(*) into v_twin_well_count from public.plate_wells w where w.organisation_id=p_organisation_id and w.plate_layout_id=v_twin_layout_id;
   select count(*) into v_observation_count from public.assay_results a where a.organisation_id=p_organisation_id and a.experiment_id=v_result.promoted_experiment_id and a.is_synthetic=true and a.provenance_type in ('simulated_tier2_qsar','simulated_tier4_parametric');
   if v_candidate_id is null or v_source_id is null or v_source_layout_id is null or v_twin_layout_id is null or v_curve_id is null or v_source_well_count<>96 or v_twin_well_count<>96 or v_observation_count<>27
      or not exists(select 1 from public.candidate_assessments a where a.id=v_result.promoted_candidate_assessment_id and a.organisation_id=p_organisation_id and a.programme_id=v_run.programme_id and a.compound_id=v_result.compound_id and coalesce(a.evidence_summary->>'source_experiment_id',v_source_id::text)=v_source_id::text and a.evidence_summary->>'simulation_experiment_id'=v_result.promoted_experiment_id::text and a.evidence_summary->>'dose_response_curve_id'=v_curve_id::text) then
     raise exception 'Promotion artifact graph is incomplete or inconsistent';
   end if;
   return jsonb_build_object('candidate_id',v_candidate_id,'assessment_id',v_result.promoted_candidate_assessment_id,'source_experiment_id',v_source_id,'simulation_experiment_id',v_result.promoted_experiment_id,'source_layout_id',v_source_layout_id,'simulation_layout_id',v_twin_layout_id,'curve_id',v_curve_id,'well_count',v_source_well_count,'observation_count',v_observation_count,'reused',true);
 end if;
 if jsonb_typeof(p_payload) is distinct from 'object' or jsonb_typeof(p_payload->'candidate') is distinct from 'object' or jsonb_typeof(p_payload->'source_experiment') is distinct from 'object' or jsonb_typeof(p_payload->'simulation_experiment') is distinct from 'object' or jsonb_typeof(p_payload->'curve') is distinct from 'object' or jsonb_typeof(p_payload->'assessment') is distinct from 'object' or jsonb_typeof(p_payload->'wells') is distinct from 'array' or jsonb_array_length(p_payload->'wells')<>96 or jsonb_typeof(p_payload->'observations') is distinct from 'array' or jsonb_array_length(p_payload->'observations')<>27 or jsonb_typeof(coalesce(p_payload->'edges','[]'::jsonb)) is distinct from 'array' or nullif(p_payload->>'created_by','') is null then
   raise exception 'Malformed promotion payload';
 end if;
 begin v_created_by:=(p_payload->>'created_by')::uuid; exception when others then raise exception 'created_by must be a UUID'; end;
 if not exists(select 1 from public.organisation_memberships m where m.organisation_id=p_organisation_id and m.user_id=v_created_by and m.role=any(array['owner','admin','principal_investigator','researcher'])) then raise exception 'Promotion actor is not an authorised organisation member'; end if;
 if (p_payload->'candidate'->>'organisation_id')::uuid is distinct from p_organisation_id or (p_payload->'candidate'->>'target_id')::uuid is distinct from v_run.target_id or (p_payload->'candidate'->>'source_compound_id')::uuid is distinct from v_result.compound_id then raise exception 'Candidate payload does not match locked screening result'; end if;
 for v_item in select value from jsonb_array_elements(coalesce(p_payload->'edges','[]'::jsonb)) loop
   v_edge_target_type:=v_item->>'target_type';
   begin v_edge_target_id:=(v_item->>'target_id')::uuid; exception when others then raise exception 'Evidence edge target_id must be a UUID'; end;
   if v_edge_target_id is null then raise exception 'Evidence edge target_id is required'; end if;
   case v_edge_target_type
    when 'biological_record' then execute 'select organisation_id from public.biological_records where id=$1' into v_edge_org using v_edge_target_id;
    when 'compound' then execute 'select organisation_id from public.compounds where id=$1' into v_edge_org using v_edge_target_id;
    when 'disease_investigation' then execute 'select organisation_id from public.disease_investigations where id=$1' into v_edge_org using v_edge_target_id;
    when 'experiment' then execute 'select organisation_id from public.experiments where id=$1' into v_edge_org using v_edge_target_id;
    when 'immunoinformatics_analysis' then execute 'select organisation_id from public.immunoinformatics_analyses where id=$1' into v_edge_org using v_edge_target_id;
    else raise exception 'Unsupported evidence edge target_type: %',coalesce(v_edge_target_type,'<null>');
   end case;
   if v_edge_org is distinct from p_organisation_id then raise exception 'Evidence edge target is missing or belongs to another organisation'; end if;
 end loop;

 insert into public.experiments(
 organisation_id,programme_id,target_id,compound_id,name,experiment_type,protocol_name,protocol_version,
 protocol_reference,biological_system,controls,conditions,replicate_design,status,created_by,
 sample_manifest,quality_control,instrument_metadata,reviewer_status,workspace_mode,assay_method_version_id
 ) values (
 p_organisation_id,v_run.programme_id,v_run.target_id,v_result.compound_id,
 p_payload->'source_experiment'->>'name','virtual_assay_design',
 'Nine-point 4PL computational follow-up design','1.0',
 'Generated transactionally from screening run '||p_run_id::text,
 coalesce(p_payload->'source_experiment'->>'biological_system','unspecified'),
 coalesce(p_payload->'source_experiment'->'controls','{}'::jsonb),
 coalesce(p_payload->'source_experiment'->'conditions','{}'::jsonb),
 coalesce(p_payload->'source_experiment'->'replicate_design','{}'::jsonb),
 'planned',(p_payload->>'created_by')::uuid,
 coalesce(p_payload->'source_experiment'->'sample_manifest','{}'::jsonb),
 '{"status":"not_assessed","note":"Computational scenario only; no wet-lab QC."}'::jsonb,
 jsonb_build_object('simulation',true,'source','Outbreak Co-Pilot','batch_run_id',p_run_id),
 'not_reviewed','live',null
 ) returning id into v_source_id;

 insert into public.experiments(
 organisation_id,programme_id,target_id,compound_id,name,experiment_type,protocol_name,protocol_version,
 protocol_reference,biological_system,controls,conditions,replicate_design,status,created_by,
 sample_manifest,quality_control,instrument_metadata,reviewer_status,workspace_mode,assay_method_version_id
 ) values (
 p_organisation_id,v_run.programme_id,v_run.target_id,v_result.compound_id,
 p_payload->'simulation_experiment'->>'name','virtual_assay_simulation',
 'Generalized computational assay simulation','1.0',
 'Sandbox twin of source experiment '||v_source_id::text,
 coalesce(p_payload->'source_experiment'->>'biological_system','unspecified'),
 coalesce(p_payload->'source_experiment'->'controls','{}'::jsonb),
 coalesce(p_payload->'source_experiment'->'conditions','{}'::jsonb),
 coalesce(p_payload->'source_experiment'->'replicate_design','{}'::jsonb),
 'planned',(p_payload->>'created_by')::uuid,
 jsonb_set(coalesce(p_payload->'simulation_experiment'->'sample_manifest','{}'::jsonb),'{simulationTwinOf}',to_jsonb(v_source_id::text),true),
 '{"status":"not_assessed","note":"Simulated, not measured."}'::jsonb,
 jsonb_build_object('simulationTwin',true,'sourceExperimentId',v_source_id),
 'not_reviewed','sandbox',null
 ) returning id into v_twin_id;

 update public.experiments set sample_manifest=sample_manifest||jsonb_build_object('simulationTwinOf',v_source_id::text)
 where id=v_twin_id;

 insert into public.plate_layouts(organisation_id,experiment_id,programme_id,plate_format,layout_version,defaults,range_rows,workspace_mode,created_by)
 values(p_organisation_id,v_source_id,v_run.programme_id,96,1,'{"design_only":true}'::jsonb,'[]'::jsonb,'live',(p_payload->>'created_by')::uuid)
 returning id into v_source_layout_id;
 insert into public.plate_layouts(organisation_id,experiment_id,programme_id,plate_format,layout_version,defaults,range_rows,workspace_mode,created_by)
 values(p_organisation_id,v_twin_id,v_run.programme_id,96,1,'{"simulation":true}'::jsonb,'[]'::jsonb,'sandbox',(p_payload->>'created_by')::uuid)
 returning id into v_twin_layout_id;

 for v_item in select value from jsonb_array_elements(coalesce(p_payload->'wells','[]'::jsonb)) loop
   insert into public.plate_wells(organisation_id,plate_layout_id,well_coordinate,sample_id,label,role,
    concentration_numeric,concentration_unit,replicate_number,compound_id,target_id,metadata,workspace_mode)
   values(p_organisation_id,v_source_layout_id,v_item->>'well_coordinate',v_item->>'sample_id',
    v_item->>'label',v_item->>'role',(v_item->>'concentration_numeric')::numeric,
    v_item->>'concentration_unit',(v_item->>'replicate_number')::integer,v_result.compound_id,
    v_run.target_id,coalesce(v_item->'metadata','{}'::jsonb),'live');
   insert into public.plate_wells(organisation_id,plate_layout_id,well_coordinate,sample_id,label,role,
    concentration_numeric,concentration_unit,replicate_number,compound_id,target_id,metadata,workspace_mode)
   values(p_organisation_id,v_twin_layout_id,v_item->>'well_coordinate',v_item->>'sample_id',
    v_item->>'label',v_item->>'role',(v_item->>'concentration_numeric')::numeric,
    v_item->>'concentration_unit',(v_item->>'replicate_number')::integer,v_result.compound_id,
    v_run.target_id,coalesce(v_item->'metadata','{}'::jsonb),'sandbox');
   v_count:=v_count+1;
 end loop;
 if v_count<>96 then raise exception 'Promotion requires exactly 96 plate wells; received %',v_count; end if;

 for v_item in select value from jsonb_array_elements(coalesce(p_payload->'observations','[]'::jsonb)) loop
  insert into public.assay_results(
   organisation_id,experiment_id,endpoint,value_numeric,unit,quality_flag,programme_id,compound_id,target_id,
   sample_id,replicate_number,replicate_type,control_role,assay_conditions,interpretation,evidence_class,
   concentration_numeric,concentration_unit,workspace_mode,is_synthetic,well_id,endpoint_key,
   provenance_type,provenance_metadata,well_coordinate,simulation_manifest,is_excluded
  ) values(
   p_organisation_id,v_twin_id,v_item->>'endpoint',(v_item->>'value_numeric')::numeric,v_item->>'unit',
   'unreviewed',v_run.programme_id,v_result.compound_id,v_run.target_id,v_item->>'sample_id',
   (v_item->>'replicate_number')::integer,'technical','test_sample',
   coalesce(v_item->'assay_conditions','{}'::jsonb),
   'Simulated response only. Not a wet-lab measurement.','derived',
   (v_item->>'concentration_numeric')::numeric,v_item->>'concentration_unit','sandbox',true,
   v_item->>'well_coordinate',v_item->>'endpoint_key',v_item->>'provenance_type',
   coalesce(v_item->'provenance_metadata','{}'::jsonb),v_item->>'well_coordinate',
   coalesce(v_item->'simulation_manifest','{}'::jsonb),false
  ) returning id into v_observation_id;
  v_observation_ids := array_append(v_observation_ids,v_observation_id);
 end loop;
 if jsonb_array_length(coalesce(p_payload->'observations','[]'::jsonb))<>27 then
   raise exception 'Promotion requires exactly 27 simulated observations';
 end if;

 insert into public.dose_response_curves(
 organisation_id,programme_id,experiment_id,compound_id,target_id,model,concentration_unit,response_definition,
 observations,fit_parameters,diagnostics,created_by,is_provisional,workspace_mode,source_observation_ids,provenance_type
 ) values(
 p_organisation_id,v_run.programme_id,v_twin_id,v_result.compound_id,v_run.target_id,
 'four_parameter_logistic','µM',p_payload->'curve'->>'response_definition',
 coalesce(p_payload->'curve'->'observations','[]'::jsonb),
 coalesce(p_payload->'curve'->'fit_parameters','{}'::jsonb),
 coalesce(p_payload->'curve'->'diagnostics','{}'::jsonb),
 (p_payload->>'created_by')::uuid,
 coalesce((p_payload->'curve'->>'is_provisional')::boolean,true),
 'sandbox',v_observation_ids,
 p_payload->>'provenance_type'
 ) returning id into v_curve_id;

 insert into public.scientific_candidates(
 organisation_id,created_by,programme_id,target_id,source_compound_id,candidate_type,candidate_key,label,
 prioritisation_method,prioritisation_explanation,evidence_class,review_status,status,docking_affinity_kcal,source_snapshot
 ) values(
 p_organisation_id,(p_payload->>'created_by')::uuid,v_run.programme_id,v_run.target_id,v_result.compound_id,
 p_payload->'candidate'->>'candidate_type',p_payload->'candidate'->>'candidate_key',
 p_payload->'candidate'->>'label',p_payload->'candidate'->>'prioritisation_method',
 p_payload->'candidate'->>'prioritisation_explanation',p_payload->'candidate'->>'evidence_class',
 p_payload->'candidate'->>'review_status',p_payload->'candidate'->>'status',v_result.vina_affinity_kcal,
 coalesce(p_payload->'candidate'->'source_snapshot','{}'::jsonb)
 ) on conflict(organisation_id,target_id,source_compound_id)
 where source_compound_id is not null and target_id is not null
 do update set source_snapshot=excluded.source_snapshot,updated_at=now()
 returning id into v_candidate_id;

 insert into public.candidate_assessments(
 organisation_id,programme_id,compound_id,assessment_stage,decision,rationale,evidence_summary,known_liabilities,unresolved_questions
 ) values(
 p_organisation_id,v_run.programme_id,v_result.compound_id,
 p_payload->'assessment'->>'assessment_stage',p_payload->'assessment'->>'decision',
 p_payload->'assessment'->>'rationale',
 coalesce(p_payload->'assessment'->'evidence_summary','{}'::jsonb)||jsonb_build_object('source_experiment_id',v_source_id,'simulation_experiment_id',v_twin_id,'dose_response_curve_id',v_curve_id,'observation_ids',to_jsonb(v_observation_ids)),
 coalesce(p_payload->'assessment'->'known_liabilities','[]'::jsonb),
 coalesce(p_payload->'assessment'->'unresolved_questions','[]'::jsonb)
 ) returning id into v_assessment_id;

 for v_item in select value from jsonb_array_elements(coalesce(p_payload->'edges','[]'::jsonb)) loop
  insert into public.evidence_relationships(
   organisation_id,programme_id,source_type,source_id,target_type,target_id,relationship,confidence,rationale,source_reference,created_by
  ) values(
   p_organisation_id,v_run.programme_id,'scientific_candidate',v_candidate_id,
   v_item->>'target_type',(v_item->>'target_id')::uuid,v_item->>'relationship',
   coalesce(v_item->>'confidence','low'),coalesce(v_item->>'rationale',''),
   coalesce(v_item->>'source_reference','{}'),(p_payload->>'created_by')::uuid
  ) on conflict(organisation_id,source_type,source_id,target_type,target_id,relationship) do nothing;
  v_edge_count:=v_edge_count+1;
 end loop;

 update public.batch_screening_results set promoted_experiment_id=v_twin_id,
 promoted_candidate_assessment_id=v_assessment_id,updated_at=now()
 where id=p_result_id and organisation_id=p_organisation_id;

 return jsonb_build_object('candidate_id',v_candidate_id,'assessment_id',v_assessment_id,
 'source_experiment_id',v_source_id,'simulation_experiment_id',v_twin_id,
 'source_layout_id',v_source_layout_id,'simulation_layout_id',v_twin_layout_id,
 'curve_id',v_curve_id,'edge_count',v_edge_count,'well_count',v_count,'observation_count',27,'reused',false);
end;
$function$

