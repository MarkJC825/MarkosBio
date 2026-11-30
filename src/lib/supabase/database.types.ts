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
          assay_conditions: Json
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
        Insert: {
          analysis_method?: string | null
          assay_conditions?: Json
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
          assay_conditions?: Json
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
            foreignKeyName: "assay_results_compound_id_fkey"
            columns: ["compound_id"]
            isOneToOne: false
            referencedRelation: "compounds"
            referencedColumns: ["id"]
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
            foreignKeyName: "assay_results_programme_id_fkey"
            columns: ["programme_id"]
            isOneToOne: false
            referencedRelation: "programmes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assay_results_target_id_fkey"
            columns: ["target_id"]
            isOneToOne: false
            referencedRelation: "targets"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_events: {
        Row: {
          action: string
          actor_id: string | null
          change_summary: Json
          entity_id: string | null
          entity_type: string
          id: string
          occurred_at: string
          organisation_id: string
        }
        Insert: {
          action: string
          actor_id?: string | null
          change_summary?: Json
          entity_id?: string | null
          entity_type: string
          id?: string
          occurred_at?: string
          organisation_id: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          change_summary?: Json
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
      candidate_assessments: {
        Row: {
          assessment_stage: string
          compound_id: string
          created_at: string
          decision: string
          evidence_summary: Json
          id: string
          known_liabilities: Json
          organisation_id: string
          programme_id: string
          rationale: string
          reviewed_at: string | null
          reviewed_by: string | null
          unresolved_questions: Json
        }
        Insert: {
          assessment_stage: string
          compound_id: string
          created_at?: string
          decision: string
          evidence_summary?: Json
          id?: string
          known_liabilities?: Json
          organisation_id: string
          programme_id: string
          rationale: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          unresolved_questions?: Json
        }
        Update: {
          assessment_stage?: string
          compound_id?: string
          created_at?: string
          decision?: string
          evidence_summary?: Json
          id?: string
          known_liabilities?: Json
          organisation_id?: string
          programme_id?: string
          rationale?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          unresolved_questions?: Json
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
            foreignKeyName: "evidence_relationships_programme_id_fkey"
            columns: ["programme_id"]
            isOneToOne: false
            referencedRelation: "programmes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "evidence_relationships_source_version_id_fkey"
            columns: ["source_version_id"]
            isOneToOne: false
            referencedRelation: "record_versions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "evidence_relationships_target_version_id_fkey"
            columns: ["target_version_id"]
            isOneToOne: false
            referencedRelation: "record_versions"
            referencedColumns: ["id"]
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
            foreignKeyName: "evidence_sources_programme_id_fkey"
            columns: ["programme_id"]
            isOneToOne: false
            referencedRelation: "programmes"
            referencedColumns: ["id"]
          },
        ]
      }
      experiments: {
        Row: {
          biological_system: string | null
          compound_id: string | null
          conditions: Json
          controls: Json
          created_at: string
          created_by: string | null
          deviations: string | null
          experiment_type: string
          id: string
          limitations: string | null
          name: string
          organisation_id: string
          performed_by: string | null
          performed_on: string | null
          programme_id: string | null
          protocol_name: string | null
          protocol_reference: string | null
          protocol_version: string | null
          replicate_design: Json
          result_summary: string | null
          status: string
          target_id: string | null
          updated_at: string
        }
        Insert: {
          biological_system?: string | null
          compound_id?: string | null
          conditions?: Json
          controls?: Json
          created_at?: string
          created_by?: string | null
          deviations?: string | null
          experiment_type: string
          id?: string
          limitations?: string | null
          name: string
          organisation_id: string
          performed_by?: string | null
          performed_on?: string | null
          programme_id?: string | null
          protocol_name?: string | null
          protocol_reference?: string | null
          protocol_version?: string | null
          replicate_design?: Json
          result_summary?: string | null
          status?: string
          target_id?: string | null
          updated_at?: string
        }
        Update: {
          biological_system?: string | null
          compound_id?: string | null
          conditions?: Json
          controls?: Json
          created_at?: string
          created_by?: string | null
          deviations?: string | null
          experiment_type?: string
          id?: string
          limitations?: string | null
          name?: string
          organisation_id?: string
          performed_by?: string | null
          performed_on?: string | null
          programme_id?: string | null
          protocol_name?: string | null
          protocol_reference?: string | null
          protocol_version?: string | null
          replicate_design?: Json
          result_summary?: string | null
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
      molecular_analyses: {
        Row: {
          analysis_status: string
          canonical_isomeric_smiles: string | null
          canonical_smiles: string | null
          compound_id: string
          created_at: string
          created_by: string | null
          descriptors: Json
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
          warnings: Json
        }
        Insert: {
          analysis_status: string
          canonical_isomeric_smiles?: string | null
          canonical_smiles?: string | null
          compound_id: string
          created_at?: string
          created_by?: string | null
          descriptors?: Json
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
          warnings?: Json
        }
        Update: {
          analysis_status?: string
          canonical_isomeric_smiles?: string | null
          canonical_smiles?: string | null
          compound_id?: string
          created_at?: string
          created_by?: string | null
          descriptors?: Json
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
          warnings?: Json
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
          organism: string | null
          organisation_id: string
          record_type: string
          retrieved_at: string | null
          sha256: string
          source_name: string | null
          source_url: string | null
          source_version: string | null
          target_id: string | null
          validation_method: string
          validation_summary: Json
          updated_at: string
        }
        Insert: {
          accession?: string | null
          content_text: string
          created_at?: string
          created_by?: string | null
          disease_investigation_id?: string | null
          gene_symbol?: string | null
          id?: string
          label: string
          organism?: string | null
          organisation_id: string
          record_type: string
          retrieved_at?: string | null
          sha256: string
          source_name?: string | null
          source_url?: string | null
          source_version?: string | null
          target_id?: string | null
          validation_method: string
          validation_summary?: Json
          updated_at?: string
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
          organism?: string | null
          organisation_id?: string
          record_type?: string
          retrieved_at?: string | null
          sha256?: string
          source_name?: string | null
          source_url?: string | null
          source_version?: string | null
          target_id?: string | null
          validation_method?: string
          validation_summary?: Json
        }
        Relationships: [
          {
            foreignKeyName: "biological_records_disease_investigation_id_organisation_id_fkey"
            columns: ["disease_investigation_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "disease_investigations"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "biological_records_target_id_organisation_id_fkey"
            columns: ["target_id", "organisation_id"]
            isOneToOne: false
            referencedRelation: "targets"
            referencedColumns: ["id", "organisation_id"]
          },
          {
            foreignKeyName: "biological_records_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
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
          research_question: string | null
          source_references: string | null
          status: string
          updated_at: string
        }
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
          research_question?: string | null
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
          research_question?: string | null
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
            foreignKeyName: "disease_investigations_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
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
          scientific_rationale: string | null
          status: string
          updated_at: string
        }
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
          snapshot: Json
          version_number: number
        }
        Insert: {
          changed_at?: string
          changed_by?: string | null
          entity_id: string
          entity_type: string
          id?: string
          operation: string
          organisation_id: string
          snapshot: Json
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
          snapshot?: Json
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
          parameters: Json
          programme_id: string | null
          protocol_reference: string | null
          software_name: string | null
          software_version: string | null
          started_at: string | null
          status: string
          target_id: string | null
          updated_at: string
        }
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
          parameters?: Json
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
          parameters?: Json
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
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      create_workspace: {
        Args: { workspace_name: string; workspace_slug: string }
        Returns: string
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
