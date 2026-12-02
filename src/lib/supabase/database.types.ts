export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      assay_results: {
        Row: {
          analysis_method: string | null
          assay_conditions: NonNullable<Json>
          compound_id: string | null
          control_role: string
          created_at: string
          endpoint: string
          evidence_class: string
          exclusion_reason: string | null
          experiment_id: string
          id: string
          interpretation: string | null
          organisation_id: string
          programme_id: string | null
          quality_flag: string
          raw_data_reference: string | null
          replicate_label: string | null
          replicate_number: number | null
          replicate_type: string | null
          sample_id: string | null
          target_id: string | null
          unit: string | null
          value_numeric: number | null
          value_text: string | null
        }
        ComputedFields: never
        Insert: {
          analysis_method?: string | null
          assay_conditions?: NonNullable<Json>
          compound_id?: string | null
          control_role?: string
          created_at?: string
          endpoint: string
          evidence_class?: string
          exclusion_reason?: string | null
          experiment_id: string
          id?: string
          interpretation?: string | null
          organisation_id: string
          programme_id?: string | null
          quality_flag?: string
          raw_data_reference?: string | null
          replicate_label?: string | null
          replicate_number?: number | null
          replicate_type?: string | null
          sample_id?: string | null
          target_id?: string | null
          unit?: string | null
          value_numeric?: number | null
          value_text?: string | null
        }
        Update: {
          analysis_method?: string | null
          assay_conditions?: NonNullable<Json>
          compound_id?: string | null
          control_role?: string
          created_at?: string
          endpoint?: string
          evidence_class?: string
          exclusion_reason?: string | null
          experiment_id?: string
          id?: string
          interpretation?: string | null
          organisation_id?: string
          programme_id?: string | null
          quality_flag?: string
          raw_data_reference?: string | null
          replicate_label?: string | null
          replicate_number?: number | null
          replicate_type?: string | null
          sample_id?: string | null
          target_id?: string | null
          unit?: string | null
          value_numeric?: number | null
          value_text?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "assay_results_compound_same_org_fk"
            columns: ["compound_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "compounds"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "assay_results_experiment_id_fkey"
            columns: ["experiment_id"]
            isOneToOne: false
            referencedRelation: "experiments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assay_results_experiment_same_org_fk"
            columns: ["experiment_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "experiments"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "assay_results_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assay_results_programme_same_org_fk"
            columns: ["programme_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "programmes"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "assay_results_target_same_org_fk"
            columns: ["target_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "targets"
            referencedColumns: ["id", "organisation_id"]
          },
        ]
      }
      audit_events: {
        Row: {
          action: string
          actor_id: string | null
          change_summary: NonNullable<Json>
          entity_id: string | null
          entity_type: string
          id: string
          occurred_at: string
          organisation_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          change_summary?: NonNullable<Json>
          entity_id?: string | null
          entity_type: string
          id?: string
          occurred_at?: string
          organisation_id: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          change_summary?: NonNullable<Json>
          entity_id?: string | null
          entity_type?: string
          id?: string
          occurred_at?: string
          organisation_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "audit_events_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
        ]
      }
      biological_records: {
        Row: {
          accession: string | null
          content_text: string
          created_at: string
          created_by: string | null
          disease_investigation_id: string | null
          gene_symbol: string | null
          id: string
          label: string
          organisation_id: string
          organism: string | null
          programme_id: string | null
          record_type: string
          retrieved_at: string | null
          sha256: string
          source_name: string | null
          source_url: string | null
          source_version: string | null
          target_id: string | null
          updated_at: string
          validation_method: string
          validation_summary: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          accession?: string | null
          content_text: string
          created_at?: string
          created_by?: string | null
          disease_investigation_id?: string | null
          gene_symbol?: string | null
          id?: string
          label: string
          organisation_id: string
          organism?: string | null
          programme_id?: string | null
          record_type: string
          retrieved_at?: string | null
          sha256: string
          source_name?: string | null
          source_url?: string | null
          source_version?: string | null
          target_id?: string | null
          updated_at?: string
          validation_method: string
          validation_summary?: NonNullable<Json>
        }
        Update: {
          accession?: string | null
          content_text?: string
          created_at?: string
          created_by?: string | null
          disease_investigation_id?: string | null
          gene_symbol?: string | null
          id?: string
          label?: string
          organisation_id?: string
          organism?: string | null
          programme_id?: string | null
          record_type?: string
          retrieved_at?: string | null
          sha256?: string
          source_name?: string | null
          source_url?: string | null
          source_version?: string | null
          target_id?: string | null
          updated_at?: string
          validation_method?: string
          validation_summary?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "biological_records_disease_investigation_id_organisation_i_fkey"
            columns: ["disease_investigation_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "disease_investigations"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "biological_records_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "biological_records_programme_id_organisation_id_fkey"
            columns: ["programme_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "programmes"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "biological_records_target_id_organisation_id_fkey"
            columns: ["target_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "targets"
            referencedColumns: ["id", "organisation_id"]
          },
        ]
      }
      candidate_assessments: {
        Row: {
          assessment_stage: string
          compound_id: string
          created_at: string
          decision: string
          evidence_summary: NonNullable<Json>
          id: string
          known_liabilities: NonNullable<Json>
          organisation_id: string
          programme_id: string
          rationale: string
          reviewed_at: string | null
          reviewed_by: string | null
          unresolved_questions: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          assessment_stage: string
          compound_id: string
          created_at?: string
          decision: string
          evidence_summary?: NonNullable<Json>
          id?: string
          known_liabilities?: NonNullable<Json>
          organisation_id: string
          programme_id: string
          rationale: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          unresolved_questions?: NonNullable<Json>
        }
        Update: {
          assessment_stage?: string
          compound_id?: string
          created_at?: string
          decision?: string
          evidence_summary?: NonNullable<Json>
          id?: string
          known_liabilities?: NonNullable<Json>
          organisation_id?: string
          programme_id?: string
          rationale?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          unresolved_questions?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "candidate_assessments_compound_id_fkey"
            columns: ["compound_id"]
            isOneToOne: false
            referencedRelation: "compounds"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "candidate_assessments_compound_same_org_fk"
            columns: ["compound_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "compounds"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "candidate_assessments_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "candidate_assessments_programme_id_fkey"
            columns: ["programme_id"]
            isOneToOne: false
            referencedRelation: "programmes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "candidate_assessments_programme_same_org_fk"
            columns: ["programme_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "programmes"
            referencedColumns: ["id", "organisation_id"]
          },
        ]
      }
      compound_evidence: {
        Row: {
          compound_id: string
          confidence: string
          created_at: string
          evidence_source_id: string
          evidence_type: string
          finding: string
          id: string
          limitations: string | null
          organisation_id: string
        }
        ComputedFields: never
        Insert: {
          compound_id: string
          confidence?: string
          created_at?: string
          evidence_source_id: string
          evidence_type: string
          finding: string
          id?: string
          limitations?: string | null
          organisation_id: string
        }
        Update: {
          compound_id?: string
          confidence?: string
          created_at?: string
          evidence_source_id?: string
          evidence_type?: string
          finding?: string
          id?: string
          limitations?: string | null
          organisation_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "compound_evidence_compound_id_fkey"
            columns: ["compound_id"]
            isOneToOne: false
            referencedRelation: "compounds"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compound_evidence_compound_same_org_fk"
            columns: ["compound_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "compounds"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "compound_evidence_evidence_source_id_fkey"
            columns: ["evidence_source_id"]
            isOneToOne: false
            referencedRelation: "evidence_sources"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compound_evidence_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compound_evidence_source_same_org_fk"
            columns: ["evidence_source_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "evidence_sources"
            referencedColumns: ["id", "organisation_id"]
          },
        ]
      }
      compounds: {
        Row: {
          canonical_smiles: string | null
          created_at: string
          created_by: string | null
          evidence_class: string
          formal_charge: number | null
          id: string
          inchi: string | null
          inchikey: string | null
          internal_code: string | null
          isomeric_smiles: string | null
          molecular_formula: string | null
          molecular_weight: number | null
          notes: string | null
          organisation_id: string
          preferred_name: string
          programme_id: string | null
          source_collection: string | null
          source_organism: string | null
          source_reference: string | null
          source_type: string
          stereochemistry_status: string | null
          structure_standardisation_version: string | null
          submitted_smiles: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          canonical_smiles?: string | null
          created_at?: string
          created_by?: string | null
          evidence_class?: string
          formal_charge?: number | null
          id?: string
          inchi?: string | null
          inchikey?: string | null
          internal_code?: string | null
          isomeric_smiles?: string | null
          molecular_formula?: string | null
          molecular_weight?: number | null
          notes?: string | null
          organisation_id: string
          preferred_name: string
          programme_id?: string | null
          source_collection?: string | null
          source_organism?: string | null
          source_reference?: string | null
          source_type?: string
          stereochemistry_status?: string | null
          structure_standardisation_version?: string | null
          submitted_smiles?: string | null
          updated_at?: string
        }
        Update: {
          canonical_smiles?: string | null
          created_at?: string
          created_by?: string | null
          evidence_class?: string
          formal_charge?: number | null
          id?: string
          inchi?: string | null
          inchikey?: string | null
          internal_code?: string | null
          isomeric_smiles?: string | null
          molecular_formula?: string | null
          molecular_weight?: number | null
          notes?: string | null
          organisation_id?: string
          preferred_name?: string
          programme_id?: string | null
          source_collection?: string | null
          source_organism?: string | null
          source_reference?: string | null
          source_type?: string
          stereochemistry_status?: string | null
          structure_standardisation_version?: string | null
          submitted_smiles?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "compounds_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compounds_programme_id_fkey"
            columns: ["programme_id"]
            isOneToOne: false
            referencedRelation: "programmes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compounds_programme_same_org_fk"
            columns: ["programme_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "programmes"
            referencedColumns: ["id", "organisation_id"]
          },
        ]
      }
      diagnostic_research_records: {
        Row: {
          analytical_sample_count: number | null
          analytical_sensitivity: number | null
          analytical_specificity: number | null
          analytical_study_design: string | null
          assay_format: string | null
          biomarker_name: string
          biomarker_type: string
          clinical_sample_count: number | null
          clinical_sensitivity: number | null
          clinical_specificity: number | null
          clinical_validation_reference: string | null
          clinical_validation_status: string
          confidence_interval: string | null
          created_at: string
          created_by: string | null
          disease_investigation_id: string | null
          evidence_class: string
          id: string
          limit_of_detection: string | null
          limitations: string | null
          organisation_id: string
          organism: string | null
          programme_id: string | null
          reference_method: string | null
          source_references: string | null
          specimen_type: string | null
          target_record_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          analytical_sample_count?: number | null
          analytical_sensitivity?: number | null
          analytical_specificity?: number | null
          analytical_study_design?: string | null
          assay_format?: string | null
          biomarker_name: string
          biomarker_type?: string
          clinical_sample_count?: number | null
          clinical_sensitivity?: number | null
          clinical_specificity?: number | null
          clinical_validation_reference?: string | null
          clinical_validation_status?: string
          confidence_interval?: string | null
          created_at?: string
          created_by?: string | null
          disease_investigation_id?: string | null
          evidence_class?: string
          id?: string
          limit_of_detection?: string | null
          limitations?: string | null
          organisation_id: string
          organism?: string | null
          programme_id?: string | null
          reference_method?: string | null
          source_references?: string | null
          specimen_type?: string | null
          target_record_id?: string | null
          updated_at?: string
        }
        Update: {
          analytical_sample_count?: number | null
          analytical_sensitivity?: number | null
          analytical_specificity?: number | null
          analytical_study_design?: string | null
          assay_format?: string | null
          biomarker_name?: string
          biomarker_type?: string
          clinical_sample_count?: number | null
          clinical_sensitivity?: number | null
          clinical_specificity?: number | null
          clinical_validation_reference?: string | null
          clinical_validation_status?: string
          confidence_interval?: string | null
          created_at?: string
          created_by?: string | null
          disease_investigation_id?: string | null
          evidence_class?: string
          id?: string
          limit_of_detection?: string | null
          limitations?: string | null
          organisation_id?: string
          organism?: string | null
          programme_id?: string | null
          reference_method?: string | null
          source_references?: string | null
          specimen_type?: string | null
          target_record_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "diagnostic_research_records_disease_investigation_id_organ_fkey"
            columns: ["disease_investigation_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "disease_investigations"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "diagnostic_research_records_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "diagnostic_research_records_programme_id_organisation_id_fkey"
            columns: ["programme_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "programmes"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "diagnostic_research_records_target_record_id_organisation__fkey"
            columns: ["target_record_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "targets"
            referencedColumns: ["id", "organisation_id"]
          },
        ]
      }
      disease_investigations: {
        Row: {
          confidence: string
          created_at: string
          created_by: string | null
          disease: string
          evidence_summary: string | null
          geographic_scope: string | null
          id: string
          name: string
          organisation_id: string
          pathogen: string | null
          pathogen_type: string
          population: string | null
          priority: string
          programme_id: string | null
          research_question: string | null
          scenario_key: string | null
          source_references: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          confidence?: string
          created_at?: string
          created_by?: string | null
          disease: string
          evidence_summary?: string | null
          geographic_scope?: string | null
          id?: string
          name: string
          organisation_id: string
          pathogen?: string | null
          pathogen_type?: string
          population?: string | null
          priority?: string
          programme_id?: string | null
          research_question?: string | null
          scenario_key?: string | null
          source_references?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          confidence?: string
          created_at?: string
          created_by?: string | null
          disease?: string
          evidence_summary?: string | null
          geographic_scope?: string | null
          id?: string
          name?: string
          organisation_id?: string
          pathogen?: string | null
          pathogen_type?: string
          population?: string | null
          priority?: string
          programme_id?: string | null
          research_question?: string | null
          scenario_key?: string | null
          source_references?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "disease_investigations_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "disease_investigations_programme_id_organisation_id_fkey"
            columns: ["programme_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "programmes"
            referencedColumns: ["id", "organisation_id"]
          },
        ]
      }
      evidence_relationships: {
        Row: {
          confidence: string
          created_at: string
          created_by: string | null
          id: string
          organisation_id: string
          programme_id: string | null
          rationale: string
          relationship: string
          source_id: string
          source_reference: string | null
          source_type: string
          source_version_id: string | null
          target_id: string
          target_type: string
          target_version_id: string | null
        }
        ComputedFields: never
        Insert: {
          confidence?: string
          created_at?: string
          created_by?: string | null
          id?: string
          organisation_id: string
          programme_id?: string | null
          rationale?: string
          relationship: string
          source_id: string
          source_reference?: string | null
          source_type: string
          source_version_id?: string | null
          target_id: string
          target_type: string
          target_version_id?: string | null
        }
        Update: {
          confidence?: string
          created_at?: string
          created_by?: string | null
          id?: string
          organisation_id?: string
          programme_id?: string | null
          rationale?: string
          relationship?: string
          source_id?: string
          source_reference?: string | null
          source_type?: string
          source_version_id?: string | null
          target_id?: string
          target_type?: string
          target_version_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "evidence_relationships_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "evidence_relationships_programme_id_organisation_id_fkey"
            columns: ["programme_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "programmes"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "evidence_relationships_source_version_same_org_fk"
            columns: ["source_version_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "record_versions"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "evidence_relationships_target_version_same_org_fk"
            columns: ["target_version_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "record_versions"
            referencedColumns: ["id", "organisation_id"]
          },
        ]
      }
      evidence_sources: {
        Row: {
          abstract_or_summary: string | null
          accessed_at: string | null
          accession: string | null
          authors: string | null
          created_at: string
          created_by: string | null
          doi: string | null
          id: string
          limitations: string | null
          organisation_id: string
          pmid: string | null
          programme_id: string | null
          publication_year: number | null
          publisher: string | null
          source_type: string
          title: string
          url: string | null
          version: string | null
        }
        ComputedFields: never
        Insert: {
          abstract_or_summary?: string | null
          accessed_at?: string | null
          accession?: string | null
          authors?: string | null
          created_at?: string
          created_by?: string | null
          doi?: string | null
          id?: string
          limitations?: string | null
          organisation_id: string
          pmid?: string | null
          programme_id?: string | null
          publication_year?: number | null
          publisher?: string | null
          source_type: string
          title: string
          url?: string | null
          version?: string | null
        }
        Update: {
          abstract_or_summary?: string | null
          accessed_at?: string | null
          accession?: string | null
          authors?: string | null
          created_at?: string
          created_by?: string | null
          doi?: string | null
          id?: string
          limitations?: string | null
          organisation_id?: string
          pmid?: string | null
          programme_id?: string | null
          publication_year?: number | null
          publisher?: string | null
          source_type?: string
          title?: string
          url?: string | null
          version?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "evidence_sources_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "evidence_sources_programme_same_org_fk"
            columns: ["programme_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "programmes"
            referencedColumns: ["id", "organisation_id"]
          },
        ]
      }
      experiments: {
        Row: {
          biological_system: string | null
          biosafety_approval_reference: string | null
          compound_id: string | null
          conditions: NonNullable<Json>
          controls: NonNullable<Json>
          created_at: string
          created_by: string | null
          deviations: string | null
          ethics_approval_reference: string | null
          experiment_type: string
          id: string
          instrument_metadata: NonNullable<Json>
          limitations: string | null
          name: string
          organisation_id: string
          performed_by: string | null
          performed_on: string | null
          programme_id: string | null
          protocol_name: string | null
          protocol_reference: string | null
          protocol_version: string | null
          quality_control: NonNullable<Json>
          replicate_design: NonNullable<Json>
          result_summary: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          reviewer_status: string
          sample_manifest: NonNullable<Json>
          status: string
          target_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          biological_system?: string | null
          biosafety_approval_reference?: string | null
          compound_id?: string | null
          conditions?: NonNullable<Json>
          controls?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          deviations?: string | null
          ethics_approval_reference?: string | null
          experiment_type: string
          id?: string
          instrument_metadata?: NonNullable<Json>
          limitations?: string | null
          name: string
          organisation_id: string
          performed_by?: string | null
          performed_on?: string | null
          programme_id?: string | null
          protocol_name?: string | null
          protocol_reference?: string | null
          protocol_version?: string | null
          quality_control?: NonNullable<Json>
          replicate_design?: NonNullable<Json>
          result_summary?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          reviewer_status?: string
          sample_manifest?: NonNullable<Json>
          status?: string
          target_id?: string | null
          updated_at?: string
        }
        Update: {
          biological_system?: string | null
          biosafety_approval_reference?: string | null
          compound_id?: string | null
          conditions?: NonNullable<Json>
          controls?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          deviations?: string | null
          ethics_approval_reference?: string | null
          experiment_type?: string
          id?: string
          instrument_metadata?: NonNullable<Json>
          limitations?: string | null
          name?: string
          organisation_id?: string
          performed_by?: string | null
          performed_on?: string | null
          programme_id?: string | null
          protocol_name?: string | null
          protocol_reference?: string | null
          protocol_version?: string | null
          quality_control?: NonNullable<Json>
          replicate_design?: NonNullable<Json>
          result_summary?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          reviewer_status?: string
          sample_manifest?: NonNullable<Json>
          status?: string
          target_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "experiments_compound_id_fkey"
            columns: ["compound_id"]
            isOneToOne: false
            referencedRelation: "compounds"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "experiments_compound_same_org_fk"
            columns: ["compound_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "compounds"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "experiments_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "experiments_programme_id_fkey"
            columns: ["programme_id"]
            isOneToOne: false
            referencedRelation: "programmes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "experiments_programme_same_org_fk"
            columns: ["programme_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "programmes"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "experiments_target_id_fkey"
            columns: ["target_id"]
            isOneToOne: false
            referencedRelation: "targets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "experiments_target_same_org_fk"
            columns: ["target_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "targets"
            referencedColumns: ["id", "organisation_id"]
          },
        ]
      }
      immunoinformatics_analyses: {
        Row: {
          analysis_type: string
          binding_rank: number | null
          binding_score: number | null
          biological_record_id: string | null
          conservation_percent: number | null
          created_at: string
          created_by: string | null
          disease_investigation_id: string | null
          epitope_region: string | null
          evidence_class: string
          external_pipeline_id: string | null
          external_result_id: string | null
          hla_allele: string | null
          id: string
          input_sequence_sha256: string | null
          limitations: string | null
          organisation_id: string
          peptide_sequence: string | null
          population_coverage_percent: number | null
          prediction_result: NonNullable<Json>
          programme_id: string | null
          result_retrieved_at: string | null
          result_status: string
          review_status: string
          reviewed_at: string | null
          reviewed_by: string | null
          source_references: string | null
          submission_payload: NonNullable<Json>
          tool_name: string
          tool_parameters: NonNullable<Json>
          tool_version: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          analysis_type: string
          binding_rank?: number | null
          binding_score?: number | null
          biological_record_id?: string | null
          conservation_percent?: number | null
          created_at?: string
          created_by?: string | null
          disease_investigation_id?: string | null
          epitope_region?: string | null
          evidence_class?: string
          external_pipeline_id?: string | null
          external_result_id?: string | null
          hla_allele?: string | null
          id?: string
          input_sequence_sha256?: string | null
          limitations?: string | null
          organisation_id: string
          peptide_sequence?: string | null
          population_coverage_percent?: number | null
          prediction_result?: NonNullable<Json>
          programme_id?: string | null
          result_retrieved_at?: string | null
          result_status?: string
          review_status?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          source_references?: string | null
          submission_payload?: NonNullable<Json>
          tool_name: string
          tool_parameters?: NonNullable<Json>
          tool_version?: string | null
          updated_at?: string
        }
        Update: {
          analysis_type?: string
          binding_rank?: number | null
          binding_score?: number | null
          biological_record_id?: string | null
          conservation_percent?: number | null
          created_at?: string
          created_by?: string | null
          disease_investigation_id?: string | null
          epitope_region?: string | null
          evidence_class?: string
          external_pipeline_id?: string | null
          external_result_id?: string | null
          hla_allele?: string | null
          id?: string
          input_sequence_sha256?: string | null
          limitations?: string | null
          organisation_id?: string
          peptide_sequence?: string | null
          population_coverage_percent?: number | null
          prediction_result?: NonNullable<Json>
          programme_id?: string | null
          result_retrieved_at?: string | null
          result_status?: string
          review_status?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          source_references?: string | null
          submission_payload?: NonNullable<Json>
          tool_name?: string
          tool_parameters?: NonNullable<Json>
          tool_version?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "immunoinformatics_analyses_biological_record_id_organisati_fkey"
            columns: ["biological_record_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "biological_records"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "immunoinformatics_analyses_disease_investigation_id_organi_fkey"
            columns: ["disease_investigation_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "disease_investigations"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "immunoinformatics_analyses_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "immunoinformatics_analyses_programme_id_organisation_id_fkey"
            columns: ["programme_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "programmes"
            referencedColumns: ["id", "organisation_id"]
          },
        ]
      }
      molecular_analyses: {
        Row: {
          analysis_status: string
          canonical_isomeric_smiles: string | null
          canonical_smiles: string | null
          compound_id: string
          created_at: string
          created_by: string | null
          descriptors: NonNullable<Json>
          id: string
          inchi: string | null
          inchikey: string | null
          input_sha256: string
          molecular_formula: string | null
          organisation_id: string
          rdkit_version: string
          service_version: string
          standardisation_pipeline: string
          submitted_smiles: string
          warnings: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          analysis_status: string
          canonical_isomeric_smiles?: string | null
          canonical_smiles?: string | null
          compound_id: string
          created_at?: string
          created_by?: string | null
          descriptors?: NonNullable<Json>
          id?: string
          inchi?: string | null
          inchikey?: string | null
          input_sha256: string
          molecular_formula?: string | null
          organisation_id: string
          rdkit_version: string
          service_version: string
          standardisation_pipeline: string
          submitted_smiles: string
          warnings?: NonNullable<Json>
        }
        Update: {
          analysis_status?: string
          canonical_isomeric_smiles?: string | null
          canonical_smiles?: string | null
          compound_id?: string
          created_at?: string
          created_by?: string | null
          descriptors?: NonNullable<Json>
          id?: string
          inchi?: string | null
          inchikey?: string | null
          input_sha256?: string
          molecular_formula?: string | null
          organisation_id?: string
          rdkit_version?: string
          service_version?: string
          standardisation_pipeline?: string
          submitted_smiles?: string
          warnings?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "molecular_analyses_compound_id_organisation_id_fkey"
            columns: ["compound_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "compounds"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "molecular_analyses_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
        ]
      }
      organisation_memberships: {
        Row: {
          created_at: string
          id: string
          organisation_id: string
          role: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          organisation_id: string
          role?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          organisation_id?: string
          role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "organisation_memberships_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
        ]
      }
      organisations: {
        Row: {
          created_at: string
          id: string
          name: string
          slug: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
          slug: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          slug?: string
          updated_at?: string
        }
        Relationships: []
      }
      pathogen_variants: {
        Row: {
          alternate_allele: string
          consequence: string | null
          coordinate_system: string
          created_at: string
          created_by: string | null
          disease_investigation_id: string
          evidence_class: string
          gene_symbol: string | null
          genome_assembly: string | null
          id: string
          notes: string | null
          organisation_id: string
          organism: string
          position: number
          reference_accession: string
          reference_allele: string
          source_reference: string
          variant_identifier: string
        }
        ComputedFields: never
        Insert: {
          alternate_allele: string
          consequence?: string | null
          coordinate_system?: string
          created_at?: string
          created_by?: string | null
          disease_investigation_id: string
          evidence_class?: string
          gene_symbol?: string | null
          genome_assembly?: string | null
          id?: string
          notes?: string | null
          organisation_id: string
          organism: string
          position: number
          reference_accession: string
          reference_allele: string
          source_reference: string
          variant_identifier: string
        }
        Update: {
          alternate_allele?: string
          consequence?: string | null
          coordinate_system?: string
          created_at?: string
          created_by?: string | null
          disease_investigation_id?: string
          evidence_class?: string
          gene_symbol?: string | null
          genome_assembly?: string | null
          id?: string
          notes?: string | null
          organisation_id?: string
          organism?: string
          position?: number
          reference_accession?: string
          reference_allele?: string
          source_reference?: string
          variant_identifier?: string
        }
        Relationships: [
          {
            foreignKeyName: "pathogen_variants_disease_investigation_id_organisation_id_fkey"
            columns: ["disease_investigation_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "disease_investigations"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "pathogen_variants_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
        ]
      }
      programme_governance_charters: {
        Row: {
          charter: string
          created_at: string
          created_by: string | null
          gate_criteria: string
          id: string
          next_review_date: string | null
          organisation_id: string
          programme_id: string
          programme_lead_id: string | null
          review_cadence_days: number
          success_criteria: string
          supervisor_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          charter?: string
          created_at?: string
          created_by?: string | null
          gate_criteria?: string
          id?: string
          next_review_date?: string | null
          organisation_id: string
          programme_id: string
          programme_lead_id?: string | null
          review_cadence_days?: number
          success_criteria?: string
          supervisor_id?: string | null
          updated_at?: string
        }
        Update: {
          charter?: string
          created_at?: string
          created_by?: string | null
          gate_criteria?: string
          id?: string
          next_review_date?: string | null
          organisation_id?: string
          programme_id?: string
          programme_lead_id?: string | null
          review_cadence_days?: number
          success_criteria?: string
          supervisor_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "programme_governance_charters_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "programme_governance_charters_programme_id_organisation_id_fkey"
            columns: ["programme_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "programmes"
            referencedColumns: ["id", "organisation_id"]
          },
        ]
      }
      programme_milestones: {
        Row: {
          completion_note: string
          created_at: string
          created_by: string | null
          description: string
          due_date: string | null
          id: string
          organisation_id: string
          owner_id: string | null
          programme_id: string
          status: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          completion_note?: string
          created_at?: string
          created_by?: string | null
          description?: string
          due_date?: string | null
          id?: string
          organisation_id: string
          owner_id?: string | null
          programme_id: string
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          completion_note?: string
          created_at?: string
          created_by?: string | null
          description?: string
          due_date?: string | null
          id?: string
          organisation_id?: string
          owner_id?: string | null
          programme_id?: string
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "programme_milestones_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "programme_milestones_programme_id_organisation_id_fkey"
            columns: ["programme_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "programmes"
            referencedColumns: ["id", "organisation_id"]
          },
        ]
      }
      programme_reviews: {
        Row: {
          actions: string
          created_at: string
          created_by: string | null
          decision: string
          id: string
          next_review_date: string | null
          organisation_id: string
          programme_id: string
          rationale: string
          review_date: string
          review_type: string
          reviewer_id: string | null
        }
        ComputedFields: never
        Insert: {
          actions?: string
          created_at?: string
          created_by?: string | null
          decision: string
          id?: string
          next_review_date?: string | null
          organisation_id: string
          programme_id: string
          rationale: string
          review_date?: string
          review_type: string
          reviewer_id?: string | null
        }
        Update: {
          actions?: string
          created_at?: string
          created_by?: string | null
          decision?: string
          id?: string
          next_review_date?: string | null
          organisation_id?: string
          programme_id?: string
          rationale?: string
          review_date?: string
          review_type?: string
          reviewer_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "programme_reviews_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "programme_reviews_programme_id_organisation_id_fkey"
            columns: ["programme_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "programmes"
            referencedColumns: ["id", "organisation_id"]
          },
        ]
      }
      programmes: {
        Row: {
          created_at: string
          created_by: string | null
          discovery_stage: string
          disease_area: string
          id: string
          name: string
          organisation_id: string
          owner_id: string | null
          research_question: string | null
          scenario_key: string | null
          scientific_rationale: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          discovery_stage?: string
          disease_area: string
          id?: string
          name: string
          organisation_id: string
          owner_id?: string | null
          research_question?: string | null
          scenario_key?: string | null
          scientific_rationale?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          discovery_stage?: string
          disease_area?: string
          id?: string
          name?: string
          organisation_id?: string
          owner_id?: string | null
          research_question?: string | null
          scenario_key?: string | null
          scientific_rationale?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "programmes_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
        ]
      }
      record_versions: {
        Row: {
          changed_at: string
          changed_by: string | null
          entity_id: string
          entity_type: string
          id: string
          operation: string
          organisation_id: string
          snapshot: NonNullable<Json>
          version_number: number
        }
        ComputedFields: never
        Insert: {
          changed_at?: string
          changed_by?: string | null
          entity_id: string
          entity_type: string
          id?: string
          operation: string
          organisation_id: string
          snapshot: NonNullable<Json>
          version_number: number
        }
        Update: {
          changed_at?: string
          changed_by?: string | null
          entity_id?: string
          entity_type?: string
          id?: string
          operation?: string
          organisation_id?: string
          snapshot?: NonNullable<Json>
          version_number?: number
        }
        Relationships: [
          {
            foreignKeyName: "record_versions_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
        ]
      }
      research_artifact_links: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          organisation_id: string
          programme_id: string | null
          rationale: string
          relationship: string
          source_artifact_id: string
          target_artifact_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          organisation_id: string
          programme_id?: string | null
          rationale?: string
          relationship: string
          source_artifact_id: string
          target_artifact_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          organisation_id?: string
          programme_id?: string | null
          rationale?: string
          relationship?: string
          source_artifact_id?: string
          target_artifact_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "research_artifact_links_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "research_artifact_links_programme_id_organisation_id_fkey"
            columns: ["programme_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "programmes"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "research_artifact_links_source_artifact_id_organisation_id_fkey"
            columns: ["source_artifact_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "research_artifacts"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "research_artifact_links_target_artifact_id_organisation_id_fkey"
            columns: ["target_artifact_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "research_artifacts"
            referencedColumns: ["id", "organisation_id"]
          },
        ]
      }
      research_artifacts: {
        Row: {
          artifact_type: string
          checksum_sha256: string | null
          created_at: string
          created_by: string | null
          description: string | null
          file_size_bytes: number | null
          id: string
          label: string
          metadata: NonNullable<Json>
          mime_type: string | null
          organisation_id: string
          programme_id: string | null
          project_id: string | null
          provenance: NonNullable<Json>
          source_candidate_id: string | null
          source_engine_job_id: string | null
          storage_path: string | null
          workflow_step_id: string | null
        }
        ComputedFields: never
        Insert: {
          artifact_type: string
          checksum_sha256?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          file_size_bytes?: number | null
          id?: string
          label: string
          metadata?: NonNullable<Json>
          mime_type?: string | null
          organisation_id: string
          programme_id?: string | null
          project_id?: string | null
          provenance?: NonNullable<Json>
          source_candidate_id?: string | null
          source_engine_job_id?: string | null
          storage_path?: string | null
          workflow_step_id?: string | null
        }
        Update: {
          artifact_type?: string
          checksum_sha256?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          file_size_bytes?: number | null
          id?: string
          label?: string
          metadata?: NonNullable<Json>
          mime_type?: string | null
          organisation_id?: string
          programme_id?: string | null
          project_id?: string | null
          provenance?: NonNullable<Json>
          source_candidate_id?: string | null
          source_engine_job_id?: string | null
          storage_path?: string | null
          workflow_step_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "research_artifacts_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "research_artifacts_programme_id_organisation_id_fkey"
            columns: ["programme_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "programmes"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "research_artifacts_project_same_org_fk"
            columns: ["project_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "research_projects"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "research_artifacts_source_candidate_same_org_fk"
            columns: ["source_candidate_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "scientific_candidates"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "research_artifacts_source_engine_job_same_org_fk"
            columns: ["source_engine_job_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "scientific_engine_jobs"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "research_artifacts_step_same_org_fk"
            columns: ["workflow_step_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "scientific_workflow_steps"
            referencedColumns: ["id", "organisation_id"]
          },
        ]
      }
      research_files: {
        Row: {
          checksum_sha256: string | null
          classification: string
          created_at: string
          file_size_bytes: number | null
          id: string
          mime_type: string | null
          organisation_id: string
          original_filename: string
          programme_id: string | null
          storage_path: string
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          checksum_sha256?: string | null
          classification?: string
          created_at?: string
          file_size_bytes?: number | null
          id?: string
          mime_type?: string | null
          organisation_id: string
          original_filename: string
          programme_id?: string | null
          storage_path: string
          uploaded_by?: string | null
        }
        Update: {
          checksum_sha256?: string | null
          classification?: string
          created_at?: string
          file_size_bytes?: number | null
          id?: string
          mime_type?: string | null
          organisation_id?: string
          original_filename?: string
          programme_id?: string | null
          storage_path?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "research_files_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "research_files_programme_id_fkey"
            columns: ["programme_id"]
            isOneToOne: false
            referencedRelation: "programmes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "research_files_programme_same_org_fk"
            columns: ["programme_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "programmes"
            referencedColumns: ["id", "organisation_id"]
          },
        ]
      }
      research_project_record_link_events: {
        Row: {
          actor_id: string | null
          event_type: string
          id: string
          link_id: string
          occurred_at: string
          organisation_id: string
          project_id: string
          rationale: string | null
          record_id: string
          record_label: string
          record_type: string
          record_version_id: string | null
          relationship: string
          snapshot: NonNullable<Json>
          workflow_step_id: string | null
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          event_type: string
          id?: string
          link_id: string
          occurred_at?: string
          organisation_id: string
          project_id: string
          rationale?: string | null
          record_id: string
          record_label: string
          record_type: string
          record_version_id?: string | null
          relationship: string
          snapshot: NonNullable<Json>
          workflow_step_id?: string | null
        }
        Update: {
          actor_id?: string | null
          event_type?: string
          id?: string
          link_id?: string
          occurred_at?: string
          organisation_id?: string
          project_id?: string
          rationale?: string | null
          record_id?: string
          record_label?: string
          record_type?: string
          record_version_id?: string | null
          relationship?: string
          snapshot?: NonNullable<Json>
          workflow_step_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "research_project_record_link_events_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "research_project_record_link_events_project_same_org_fk"
            columns: ["project_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "research_projects"
            referencedColumns: ["id", "organisation_id"]
          },
        ]
      }
      research_project_record_links: {
        Row: {
          assay_result_id: string | null
          biological_record_id: string | null
          candidate_assessment_id: string | null
          compound_id: string | null
          created_at: string
          diagnostic_record_id: string | null
          disease_investigation_id: string | null
          evidence_source_id: string | null
          experiment_id: string | null
          id: string
          immunoinformatics_analysis_id: string | null
          linked_by: string | null
          molecular_analysis_id: string | null
          organisation_id: string
          pathogen_variant_id: string | null
          programme_record_id: string | null
          project_id: string
          rationale: string | null
          record_id: string
          record_label: string
          record_type: string
          record_version_id: string | null
          relationship: string
          research_artifact_id: string | null
          research_file_id: string | null
          scientific_candidate_id: string | null
          scientific_engine_job_id: string | null
          screening_job_id: string | null
          screening_result_id: string | null
          target_id: string | null
          vaccine_record_id: string | null
          workflow_step_id: string | null
        }
        ComputedFields: never
        Insert: {
          assay_result_id?: string | null
          biological_record_id?: string | null
          candidate_assessment_id?: string | null
          compound_id?: string | null
          created_at?: string
          diagnostic_record_id?: string | null
          disease_investigation_id?: string | null
          evidence_source_id?: string | null
          experiment_id?: string | null
          id?: string
          immunoinformatics_analysis_id?: string | null
          linked_by?: string | null
          molecular_analysis_id?: string | null
          organisation_id: string
          pathogen_variant_id?: string | null
          programme_record_id?: string | null
          project_id: string
          rationale?: string | null
          record_id: string
          record_label: string
          record_type: string
          record_version_id?: string | null
          relationship?: string
          research_artifact_id?: string | null
          research_file_id?: string | null
          scientific_candidate_id?: string | null
          scientific_engine_job_id?: string | null
          screening_job_id?: string | null
          screening_result_id?: string | null
          target_id?: string | null
          vaccine_record_id?: string | null
          workflow_step_id?: string | null
        }
        Update: {
          assay_result_id?: string | null
          biological_record_id?: string | null
          candidate_assessment_id?: string | null
          compound_id?: string | null
          created_at?: string
          diagnostic_record_id?: string | null
          disease_investigation_id?: string | null
          evidence_source_id?: string | null
          experiment_id?: string | null
          id?: string
          immunoinformatics_analysis_id?: string | null
          linked_by?: string | null
          molecular_analysis_id?: string | null
          organisation_id?: string
          pathogen_variant_id?: string | null
          programme_record_id?: string | null
          project_id?: string
          rationale?: string | null
          record_id?: string
          record_label?: string
          record_type?: string
          record_version_id?: string | null
          relationship?: string
          research_artifact_id?: string | null
          research_file_id?: string | null
          scientific_candidate_id?: string | null
          scientific_engine_job_id?: string | null
          screening_job_id?: string | null
          screening_result_id?: string | null
          target_id?: string | null
          vaccine_record_id?: string | null
          workflow_step_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "research_project_record_links_artifact_fk"
            columns: ["research_artifact_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "research_artifacts"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "research_project_record_links_assay_fk"
            columns: ["assay_result_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "assay_results"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "research_project_record_links_biological_fk"
            columns: ["biological_record_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "biological_records"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "research_project_record_links_candidate_assessment_fk"
            columns: ["candidate_assessment_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "candidate_assessments"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "research_project_record_links_compound_fk"
            columns: ["compound_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "compounds"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "research_project_record_links_diagnostic_fk"
            columns: ["diagnostic_record_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "diagnostic_research_records"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "research_project_record_links_engine_job_fk"
            columns: ["scientific_engine_job_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "scientific_engine_jobs"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "research_project_record_links_evidence_fk"
            columns: ["evidence_source_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "evidence_sources"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "research_project_record_links_experiment_fk"
            columns: ["experiment_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "experiments"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "research_project_record_links_file_fk"
            columns: ["research_file_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "research_files"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "research_project_record_links_immunoinformatics_fk"
            columns: ["immunoinformatics_analysis_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "immunoinformatics_analyses"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "research_project_record_links_investigation_fk"
            columns: ["disease_investigation_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "disease_investigations"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "research_project_record_links_molecular_analysis_fk"
            columns: ["molecular_analysis_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "molecular_analyses"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "research_project_record_links_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "research_project_record_links_programme_fk"
            columns: ["programme_record_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "programmes"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "research_project_record_links_project_same_org_fk"
            columns: ["project_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "research_projects"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "research_project_record_links_scientific_candidate_fk"
            columns: ["scientific_candidate_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "scientific_candidates"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "research_project_record_links_screen_job_fk"
            columns: ["screening_job_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "screening_jobs"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "research_project_record_links_screen_result_fk"
            columns: ["screening_result_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "screening_results"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "research_project_record_links_step_same_org_fk"
            columns: ["workflow_step_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "scientific_workflow_steps"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "research_project_record_links_target_fk"
            columns: ["target_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "targets"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "research_project_record_links_vaccine_fk"
            columns: ["vaccine_record_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "vaccine_research_records"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "research_project_record_links_variant_fk"
            columns: ["pathogen_variant_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "pathogen_variants"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "research_project_record_links_version_same_org_fk"
            columns: ["record_version_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "record_versions"
            referencedColumns: ["id", "organisation_id"]
          },
        ]
      }
      research_projects: {
        Row: {
          created_at: string
          created_by: string | null
          disease_investigation_id: string | null
          entry_entity_id: string | null
          entry_entity_type: string | null
          id: string
          metadata: NonNullable<Json>
          objective: string
          organisation_id: string
          programme_id: string | null
          research_question: string | null
          status: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          disease_investigation_id?: string | null
          entry_entity_id?: string | null
          entry_entity_type?: string | null
          id?: string
          metadata?: NonNullable<Json>
          objective: string
          organisation_id: string
          programme_id?: string | null
          research_question?: string | null
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          disease_investigation_id?: string | null
          entry_entity_id?: string | null
          entry_entity_type?: string | null
          id?: string
          metadata?: NonNullable<Json>
          objective?: string
          organisation_id?: string
          programme_id?: string | null
          research_question?: string | null
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "research_projects_disease_investigation_id_organisation_id_fkey"
            columns: ["disease_investigation_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "disease_investigations"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "research_projects_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "research_projects_programme_id_organisation_id_fkey"
            columns: ["programme_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "programmes"
            referencedColumns: ["id", "organisation_id"]
          },
        ]
      }
      scientific_candidates: {
        Row: {
          candidate_key: string
          candidate_type: string
          created_at: string
          created_by: string | null
          evidence_class: string
          hla_allele: string | null
          id: string
          label: string
          organisation_id: string
          percentile_rank: number | null
          prediction_score: number | null
          prioritisation_explanation: string
          prioritisation_method: string
          programme_id: string | null
          review_rationale: string | null
          review_status: string
          reviewed_at: string | null
          reviewer_id: string | null
          sequence: string | null
          source_analysis_id: string | null
          source_engine_job_id: string | null
          source_snapshot: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          candidate_key: string
          candidate_type: string
          created_at?: string
          created_by?: string | null
          evidence_class?: string
          hla_allele?: string | null
          id?: string
          label: string
          organisation_id: string
          percentile_rank?: number | null
          prediction_score?: number | null
          prioritisation_explanation: string
          prioritisation_method: string
          programme_id?: string | null
          review_rationale?: string | null
          review_status?: string
          reviewed_at?: string | null
          reviewer_id?: string | null
          sequence?: string | null
          source_analysis_id?: string | null
          source_engine_job_id?: string | null
          source_snapshot?: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          candidate_key?: string
          candidate_type?: string
          created_at?: string
          created_by?: string | null
          evidence_class?: string
          hla_allele?: string | null
          id?: string
          label?: string
          organisation_id?: string
          percentile_rank?: number | null
          prediction_score?: number | null
          prioritisation_explanation?: string
          prioritisation_method?: string
          programme_id?: string | null
          review_rationale?: string | null
          review_status?: string
          reviewed_at?: string | null
          reviewer_id?: string | null
          sequence?: string | null
          source_analysis_id?: string | null
          source_engine_job_id?: string | null
          source_snapshot?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "scientific_candidates_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scientific_candidates_programme_id_organisation_id_fkey"
            columns: ["programme_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "programmes"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "scientific_candidates_source_analysis_same_org_fk"
            columns: ["source_analysis_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "immunoinformatics_analyses"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "scientific_candidates_source_engine_job_same_org_fk"
            columns: ["source_engine_job_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "scientific_engine_jobs"
            referencedColumns: ["id", "organisation_id"]
          },
        ]
      }
      scientific_engine_job_events: {
        Row: {
          actor_id: string | null
          details: NonNullable<Json>
          event_type: string
          from_status: string | null
          id: string
          job_id: string
          occurred_at: string
          organisation_id: string
          to_status: string | null
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          details?: NonNullable<Json>
          event_type: string
          from_status?: string | null
          id?: string
          job_id: string
          occurred_at?: string
          organisation_id: string
          to_status?: string | null
        }
        Update: {
          actor_id?: string | null
          details?: NonNullable<Json>
          event_type?: string
          from_status?: string | null
          id?: string
          job_id?: string
          occurred_at?: string
          organisation_id?: string
          to_status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "scientific_engine_job_events_job_id_organisation_id_fkey"
            columns: ["job_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "scientific_engine_jobs"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "scientific_engine_job_events_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
        ]
      }
      scientific_engine_jobs: {
        Row: {
          attempt_count: number
          available_at: string
          completed_at: string | null
          created_at: string
          created_by: string | null
          engine_key: string
          engine_version: string | null
          external_job_id: string | null
          failure_reason: string | null
          heartbeat_at: string | null
          id: string
          idempotency_key: string | null
          input_sha256: string | null
          input_snapshot: NonNullable<Json>
          lease_expires_at: string | null
          lease_owner: string | null
          max_attempts: number
          organisation_id: string
          output_files: NonNullable<Json>
          output_metadata: NonNullable<Json>
          parameters: NonNullable<Json>
          priority: number
          programme_id: string | null
          progress_message: string | null
          progress_percent: number | null
          project_id: string | null
          started_at: string | null
          status: string
          submitted_at: string | null
          updated_at: string
          warnings: NonNullable<Json>
          workflow_step_id: string | null
        }
        ComputedFields: never
        Insert: {
          attempt_count?: number
          available_at?: string
          completed_at?: string | null
          created_at?: string
          created_by?: string | null
          engine_key: string
          engine_version?: string | null
          external_job_id?: string | null
          failure_reason?: string | null
          heartbeat_at?: string | null
          id?: string
          idempotency_key?: string | null
          input_sha256?: string | null
          input_snapshot?: NonNullable<Json>
          lease_expires_at?: string | null
          lease_owner?: string | null
          max_attempts?: number
          organisation_id: string
          output_files?: NonNullable<Json>
          output_metadata?: NonNullable<Json>
          parameters?: NonNullable<Json>
          priority?: number
          programme_id?: string | null
          progress_message?: string | null
          progress_percent?: number | null
          project_id?: string | null
          started_at?: string | null
          status?: string
          submitted_at?: string | null
          updated_at?: string
          warnings?: NonNullable<Json>
          workflow_step_id?: string | null
        }
        Update: {
          attempt_count?: number
          available_at?: string
          completed_at?: string | null
          created_at?: string
          created_by?: string | null
          engine_key?: string
          engine_version?: string | null
          external_job_id?: string | null
          failure_reason?: string | null
          heartbeat_at?: string | null
          id?: string
          idempotency_key?: string | null
          input_sha256?: string | null
          input_snapshot?: NonNullable<Json>
          lease_expires_at?: string | null
          lease_owner?: string | null
          max_attempts?: number
          organisation_id?: string
          output_files?: NonNullable<Json>
          output_metadata?: NonNullable<Json>
          parameters?: NonNullable<Json>
          priority?: number
          programme_id?: string | null
          progress_message?: string | null
          progress_percent?: number | null
          project_id?: string | null
          started_at?: string | null
          status?: string
          submitted_at?: string | null
          updated_at?: string
          warnings?: NonNullable<Json>
          workflow_step_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "scientific_engine_jobs_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scientific_engine_jobs_programme_id_organisation_id_fkey"
            columns: ["programme_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "programmes"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "scientific_engine_jobs_project_same_org_fk"
            columns: ["project_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "research_projects"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "scientific_engine_jobs_step_same_org_fk"
            columns: ["workflow_step_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "scientific_workflow_steps"
            referencedColumns: ["id", "organisation_id"]
          },
        ]
      }
      scientific_workflow_events: {
        Row: {
          actor_id: string | null
          details: NonNullable<Json>
          event_type: string
          from_status: string | null
          id: string
          occurred_at: string
          organisation_id: string
          to_status: string | null
          workflow_instance_id: string
          workflow_step_id: string | null
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          details?: NonNullable<Json>
          event_type: string
          from_status?: string | null
          id?: string
          occurred_at?: string
          organisation_id: string
          to_status?: string | null
          workflow_instance_id: string
          workflow_step_id?: string | null
        }
        Update: {
          actor_id?: string | null
          details?: NonNullable<Json>
          event_type?: string
          from_status?: string | null
          id?: string
          occurred_at?: string
          organisation_id?: string
          to_status?: string | null
          workflow_instance_id?: string
          workflow_step_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "scientific_workflow_events_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scientific_workflow_events_step_same_instance_fk"
            columns: [
              "workflow_step_id",
              "organisation_id",
              "workflow_instance_id",
            ]
            isOneToOne: false
            referencedRelation: "scientific_workflow_steps"
            referencedColumns: ["id", "organisation_id", "workflow_instance_id"]
          },
          {
            foreignKeyName: "scientific_workflow_events_workflow_instance_id_organisati_fkey"
            columns: ["workflow_instance_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "scientific_workflow_instances"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "scientific_workflow_events_workflow_step_id_organisation_i_fkey"
            columns: ["workflow_step_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "scientific_workflow_steps"
            referencedColumns: ["id", "organisation_id"]
          },
        ]
      }
      scientific_workflow_facts: {
        Row: {
          evidence_refs: NonNullable<Json>
          fact_key: string
          id: string
          organisation_id: string
          rationale: string
          recorded_at: string
          recorded_by: string | null
          updated_at: string
          value: boolean
          workflow_instance_id: string
        }
        ComputedFields: never
        Insert: {
          evidence_refs?: NonNullable<Json>
          fact_key: string
          id?: string
          organisation_id: string
          rationale: string
          recorded_at?: string
          recorded_by?: string | null
          updated_at?: string
          value: boolean
          workflow_instance_id: string
        }
        Update: {
          evidence_refs?: NonNullable<Json>
          fact_key?: string
          id?: string
          organisation_id?: string
          rationale?: string
          recorded_at?: string
          recorded_by?: string | null
          updated_at?: string
          value?: boolean
          workflow_instance_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "scientific_workflow_facts_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scientific_workflow_facts_workflow_instance_id_organisatio_fkey"
            columns: ["workflow_instance_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "scientific_workflow_instances"
            referencedColumns: ["id", "organisation_id"]
          },
        ]
      }
      scientific_workflow_instances: {
        Row: {
          completed_at: string | null
          definition_snapshot: NonNullable<Json>
          id: string
          metadata: NonNullable<Json>
          organisation_id: string
          project_id: string
          started_at: string
          started_by: string | null
          status: string
          template_id: string
          template_key: string
          template_version: number
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          definition_snapshot: NonNullable<Json>
          id?: string
          metadata?: NonNullable<Json>
          organisation_id: string
          project_id: string
          started_at?: string
          started_by?: string | null
          status?: string
          template_id: string
          template_key: string
          template_version: number
        }
        Update: {
          completed_at?: string | null
          definition_snapshot?: NonNullable<Json>
          id?: string
          metadata?: NonNullable<Json>
          organisation_id?: string
          project_id?: string
          started_at?: string
          started_by?: string | null
          status?: string
          template_id?: string
          template_key?: string
          template_version?: number
        }
        Relationships: [
          {
            foreignKeyName: "scientific_workflow_instances_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scientific_workflow_instances_project_id_organisation_id_fkey"
            columns: ["project_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "research_projects"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "scientific_workflow_instances_template_version_fk"
            columns: ["template_id", "template_key", "template_version"]
            isOneToOne: false
            referencedRelation: "scientific_workflow_templates"
            referencedColumns: ["id", "workflow_key", "version"]
          },
        ]
      }
      scientific_workflow_steps: {
        Row: {
          blocked_reasons: NonNullable<Json>
          completed_at: string | null
          completed_by: string | null
          created_at: string
          definition_snapshot: NonNullable<Json>
          depends_on: string[]
          discipline: string
          engine_job_id: string | null
          failure_rationale: string | null
          id: string
          input_refs: NonNullable<Json>
          optional_when: string | null
          organisation_id: string
          output_refs: NonNullable<Json>
          prerequisite_snapshot: NonNullable<Json>
          required_facts: string[]
          started_at: string | null
          status: string
          step_key: string
          step_type: string
          title: string
          updated_at: string
          waiver_rationale: string | null
          workflow_instance_id: string
        }
        ComputedFields: never
        Insert: {
          blocked_reasons?: NonNullable<Json>
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          definition_snapshot: NonNullable<Json>
          depends_on?: string[]
          discipline: string
          engine_job_id?: string | null
          failure_rationale?: string | null
          id?: string
          input_refs?: NonNullable<Json>
          optional_when?: string | null
          organisation_id: string
          output_refs?: NonNullable<Json>
          prerequisite_snapshot?: NonNullable<Json>
          required_facts?: string[]
          started_at?: string | null
          status?: string
          step_key: string
          step_type: string
          title: string
          updated_at?: string
          waiver_rationale?: string | null
          workflow_instance_id: string
        }
        Update: {
          blocked_reasons?: NonNullable<Json>
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          definition_snapshot?: NonNullable<Json>
          depends_on?: string[]
          discipline?: string
          engine_job_id?: string | null
          failure_rationale?: string | null
          id?: string
          input_refs?: NonNullable<Json>
          optional_when?: string | null
          organisation_id?: string
          output_refs?: NonNullable<Json>
          prerequisite_snapshot?: NonNullable<Json>
          required_facts?: string[]
          started_at?: string | null
          status?: string
          step_key?: string
          step_type?: string
          title?: string
          updated_at?: string
          waiver_rationale?: string | null
          workflow_instance_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "scientific_workflow_steps_engine_job_id_organisation_id_fkey"
            columns: ["engine_job_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "scientific_engine_jobs"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "scientific_workflow_steps_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scientific_workflow_steps_workflow_instance_id_organisatio_fkey"
            columns: ["workflow_instance_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "scientific_workflow_instances"
            referencedColumns: ["id", "organisation_id"]
          },
        ]
      }
      scientific_workflow_templates: {
        Row: {
          created_at: string
          definition: NonNullable<Json>
          definition_sha256: string
          description: string
          discipline: string
          id: string
          objective: string
          published_at: string | null
          status: string
          title: string
          version: number
          workflow_key: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          definition: NonNullable<Json>
          definition_sha256: string
          description?: string
          discipline: string
          id?: string
          objective: string
          published_at?: string | null
          status?: string
          title: string
          version: number
          workflow_key: string
        }
        Update: {
          created_at?: string
          definition?: NonNullable<Json>
          definition_sha256?: string
          description?: string
          discipline?: string
          id?: string
          objective?: string
          published_at?: string | null
          status?: string
          title?: string
          version?: number
          workflow_key?: string
        }
        Relationships: []
      }
      screening_jobs: {
        Row: {
          completed_at: string | null
          created_at: string
          created_by: string | null
          failure_reason: string | null
          id: string
          input_dataset_checksum: string | null
          input_dataset_name: string | null
          input_dataset_version: string | null
          method: string
          name: string
          organisation_id: string
          parameters: NonNullable<Json>
          programme_id: string | null
          protocol_reference: string | null
          software_name: string | null
          software_version: string | null
          started_at: string | null
          status: string
          target_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          created_at?: string
          created_by?: string | null
          failure_reason?: string | null
          id?: string
          input_dataset_checksum?: string | null
          input_dataset_name?: string | null
          input_dataset_version?: string | null
          method: string
          name: string
          organisation_id: string
          parameters?: NonNullable<Json>
          programme_id?: string | null
          protocol_reference?: string | null
          software_name?: string | null
          software_version?: string | null
          started_at?: string | null
          status?: string
          target_id?: string | null
          updated_at?: string
        }
        Update: {
          completed_at?: string | null
          created_at?: string
          created_by?: string | null
          failure_reason?: string | null
          id?: string
          input_dataset_checksum?: string | null
          input_dataset_name?: string | null
          input_dataset_version?: string | null
          method?: string
          name?: string
          organisation_id?: string
          parameters?: NonNullable<Json>
          programme_id?: string | null
          protocol_reference?: string | null
          software_name?: string | null
          software_version?: string | null
          started_at?: string | null
          status?: string
          target_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "screening_jobs_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "screening_jobs_programme_id_fkey"
            columns: ["programme_id"]
            isOneToOne: false
            referencedRelation: "programmes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "screening_jobs_programme_same_org_fk"
            columns: ["programme_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "programmes"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "screening_jobs_target_id_fkey"
            columns: ["target_id"]
            isOneToOne: false
            referencedRelation: "targets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "screening_jobs_target_same_org_fk"
            columns: ["target_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "targets"
            referencedColumns: ["id", "organisation_id"]
          },
        ]
      }
      screening_results: {
        Row: {
          compound_id: string
          created_at: string
          id: string
          interpretation: string | null
          limitations: string | null
          organisation_id: string
          rank: number | null
          raw_output_reference: string | null
          score_name: string
          score_unit: string | null
          score_value: number | null
          screening_job_id: string
        }
        ComputedFields: never
        Insert: {
          compound_id: string
          created_at?: string
          id?: string
          interpretation?: string | null
          limitations?: string | null
          organisation_id: string
          rank?: number | null
          raw_output_reference?: string | null
          score_name: string
          score_unit?: string | null
          score_value?: number | null
          screening_job_id: string
        }
        Update: {
          compound_id?: string
          created_at?: string
          id?: string
          interpretation?: string | null
          limitations?: string | null
          organisation_id?: string
          rank?: number | null
          raw_output_reference?: string | null
          score_name?: string
          score_unit?: string | null
          score_value?: number | null
          screening_job_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "screening_results_compound_id_fkey"
            columns: ["compound_id"]
            isOneToOne: false
            referencedRelation: "compounds"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "screening_results_compound_same_org_fk"
            columns: ["compound_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "compounds"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "screening_results_job_same_org_fk"
            columns: ["screening_job_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "screening_jobs"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "screening_results_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "screening_results_screening_job_id_fkey"
            columns: ["screening_job_id"]
            isOneToOne: false
            referencedRelation: "screening_jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      stage_gate_decisions: {
        Row: {
          conditions: string
          created_at: string
          created_by: string | null
          decided_at: string | null
          decision_rationale: string
          from_stage: string
          id: string
          organisation_id: string
          programme_id: string
          reviewer_id: string | null
          status: string
          submitted_version_reference: NonNullable<Json>
          to_stage: string
        }
        ComputedFields: never
        Insert: {
          conditions?: string
          created_at?: string
          created_by?: string | null
          decided_at?: string | null
          decision_rationale?: string
          from_stage: string
          id?: string
          organisation_id: string
          programme_id: string
          reviewer_id?: string | null
          status?: string
          submitted_version_reference?: NonNullable<Json>
          to_stage: string
        }
        Update: {
          conditions?: string
          created_at?: string
          created_by?: string | null
          decided_at?: string | null
          decision_rationale?: string
          from_stage?: string
          id?: string
          organisation_id?: string
          programme_id?: string
          reviewer_id?: string | null
          status?: string
          submitted_version_reference?: NonNullable<Json>
          to_stage?: string
        }
        Relationships: [
          {
            foreignKeyName: "stage_gate_decisions_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stage_gate_decisions_programme_id_organisation_id_fkey"
            columns: ["programme_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "programmes"
            referencedColumns: ["id", "organisation_id"]
          },
        ]
      }
      target_evidence: {
        Row: {
          confidence: string
          created_at: string
          evidence_source_id: string
          evidence_type: string
          finding: string
          id: string
          limitations: string | null
          organisation_id: string
          target_id: string
        }
        ComputedFields: never
        Insert: {
          confidence?: string
          created_at?: string
          evidence_source_id: string
          evidence_type: string
          finding: string
          id?: string
          limitations?: string | null
          organisation_id: string
          target_id: string
        }
        Update: {
          confidence?: string
          created_at?: string
          evidence_source_id?: string
          evidence_type?: string
          finding?: string
          id?: string
          limitations?: string | null
          organisation_id?: string
          target_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "target_evidence_evidence_source_id_fkey"
            columns: ["evidence_source_id"]
            isOneToOne: false
            referencedRelation: "evidence_sources"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "target_evidence_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "target_evidence_source_same_org_fk"
            columns: ["evidence_source_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "evidence_sources"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "target_evidence_target_id_fkey"
            columns: ["target_id"]
            isOneToOne: false
            referencedRelation: "targets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "target_evidence_target_same_org_fk"
            columns: ["target_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "targets"
            referencedColumns: ["id", "organisation_id"]
          },
        ]
      }
      targets: {
        Row: {
          biological_rationale: string | null
          created_at: string
          created_by: string | null
          disease_investigation_id: string | null
          ensembl_id: string | null
          gene_symbol: string | null
          id: string
          organisation_id: string
          organism: string
          preferred_name: string
          programme_id: string | null
          protein_sequence: string | null
          sequence_checksum: string | null
          structure_accession: string | null
          structure_source: string | null
          structure_version: string | null
          target_class: string | null
          taxon_id: string | null
          uniprot_accession: string | null
          updated_at: string
          validation_status: string
        }
        ComputedFields: never
        Insert: {
          biological_rationale?: string | null
          created_at?: string
          created_by?: string | null
          disease_investigation_id?: string | null
          ensembl_id?: string | null
          gene_symbol?: string | null
          id?: string
          organisation_id: string
          organism: string
          preferred_name: string
          programme_id?: string | null
          protein_sequence?: string | null
          sequence_checksum?: string | null
          structure_accession?: string | null
          structure_source?: string | null
          structure_version?: string | null
          target_class?: string | null
          taxon_id?: string | null
          uniprot_accession?: string | null
          updated_at?: string
          validation_status?: string
        }
        Update: {
          biological_rationale?: string | null
          created_at?: string
          created_by?: string | null
          disease_investigation_id?: string | null
          ensembl_id?: string | null
          gene_symbol?: string | null
          id?: string
          organisation_id?: string
          organism?: string
          preferred_name?: string
          programme_id?: string | null
          protein_sequence?: string | null
          sequence_checksum?: string | null
          structure_accession?: string | null
          structure_source?: string | null
          structure_version?: string | null
          target_class?: string | null
          taxon_id?: string | null
          uniprot_accession?: string | null
          updated_at?: string
          validation_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "targets_disease_investigation_same_org_fk"
            columns: ["disease_investigation_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "disease_investigations"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "targets_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "targets_programme_id_fkey"
            columns: ["programme_id"]
            isOneToOne: false
            referencedRelation: "programmes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "targets_programme_same_org_fk"
            columns: ["programme_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "programmes"
            referencedColumns: ["id", "organisation_id"]
          },
        ]
      }
      vaccine_research_records: {
        Row: {
          adjuvant_rationale: string | null
          antigen_name: string
          antigen_sequence_sha256: string | null
          antigen_type: string
          biological_record_id: string | null
          candidate_status: string
          construct_description: string | null
          construct_platform: string | null
          created_at: string
          created_by: string | null
          delivery_route: string | null
          disease_investigation_id: string | null
          evidence_class: string
          expression_system: string | null
          id: string
          limitations: string | null
          organisation_id: string
          organism: string | null
          programme_id: string | null
          sequence_accession: string | null
          source_references: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          adjuvant_rationale?: string | null
          antigen_name: string
          antigen_sequence_sha256?: string | null
          antigen_type?: string
          biological_record_id?: string | null
          candidate_status?: string
          construct_description?: string | null
          construct_platform?: string | null
          created_at?: string
          created_by?: string | null
          delivery_route?: string | null
          disease_investigation_id?: string | null
          evidence_class?: string
          expression_system?: string | null
          id?: string
          limitations?: string | null
          organisation_id: string
          organism?: string | null
          programme_id?: string | null
          sequence_accession?: string | null
          source_references?: string | null
          updated_at?: string
        }
        Update: {
          adjuvant_rationale?: string | null
          antigen_name?: string
          antigen_sequence_sha256?: string | null
          antigen_type?: string
          biological_record_id?: string | null
          candidate_status?: string
          construct_description?: string | null
          construct_platform?: string | null
          created_at?: string
          created_by?: string | null
          delivery_route?: string | null
          disease_investigation_id?: string | null
          evidence_class?: string
          expression_system?: string | null
          id?: string
          limitations?: string | null
          organisation_id?: string
          organism?: string | null
          programme_id?: string | null
          sequence_accession?: string | null
          source_references?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "vaccine_research_records_biological_record_id_organisation_fkey"
            columns: ["biological_record_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "biological_records"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "vaccine_research_records_disease_investigation_id_organisa_fkey"
            columns: ["disease_investigation_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "disease_investigations"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "vaccine_research_records_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vaccine_research_records_programme_id_organisation_id_fkey"
            columns: ["programme_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "programmes"
            referencedColumns: ["id", "organisation_id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      claim_scientific_engine_jobs: {
        Args: {
          p_batch_size?: number
          p_lease_seconds?: number
          p_worker_id: string
        }
        Returns: {
          attempt_count: number
          available_at: string
          completed_at: string | null
          created_at: string
          created_by: string | null
          engine_key: string
          engine_version: string | null
          external_job_id: string | null
          failure_reason: string | null
          heartbeat_at: string | null
          id: string
          idempotency_key: string | null
          input_sha256: string | null
          input_snapshot: NonNullable<Json>
          lease_expires_at: string | null
          lease_owner: string | null
          max_attempts: number
          organisation_id: string
          output_files: NonNullable<Json>
          output_metadata: NonNullable<Json>
          parameters: NonNullable<Json>
          priority: number
          programme_id: string | null
          progress_message: string | null
          progress_percent: number | null
          project_id: string | null
          started_at: string | null
          status: string
          submitted_at: string | null
          updated_at: string
          warnings: NonNullable<Json>
          workflow_step_id: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "scientific_engine_jobs"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      claim_scientific_engine_jobs_for_engines: {
        Args: {
          p_batch_size?: number
          p_engine_keys: string[]
          p_lease_seconds?: number
          p_worker_id: string
        }
        Returns: {
          attempt_count: number
          available_at: string
          completed_at: string | null
          created_at: string
          created_by: string | null
          engine_key: string
          engine_version: string | null
          external_job_id: string | null
          failure_reason: string | null
          heartbeat_at: string | null
          id: string
          idempotency_key: string | null
          input_sha256: string | null
          input_snapshot: NonNullable<Json>
          lease_expires_at: string | null
          lease_owner: string | null
          max_attempts: number
          organisation_id: string
          output_files: NonNullable<Json>
          output_metadata: NonNullable<Json>
          parameters: NonNullable<Json>
          priority: number
          programme_id: string | null
          progress_message: string | null
          progress_percent: number | null
          project_id: string | null
          started_at: string | null
          status: string
          submitted_at: string | null
          updated_at: string
          warnings: NonNullable<Json>
          workflow_step_id: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "scientific_engine_jobs"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      create_workspace: {
        Args: { workspace_name: string; workspace_slug: string }
        Returns: string
      }
      decide_stage_gate: {
        Args: {
          p_conditions?: string
          p_decision_id: string
          p_rationale: string
          p_status: string
        }
        Returns: boolean
      }
      finish_scientific_engine_job: {
        Args: {
          p_failure_reason?: string
          p_job_id: string
          p_outcome: string
          p_output_files?: Json
          p_output_metadata?: Json
          p_warnings?: Json
          p_worker_id: string
        }
        Returns: boolean
      }
      heartbeat_scientific_engine_job: {
        Args: {
          p_job_id: string
          p_lease_seconds?: number
          p_progress_message?: string
          p_progress_percent?: number
          p_worker_id: string
        }
        Returns: boolean
      }
      requeue_expired_scientific_engine_jobs: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
