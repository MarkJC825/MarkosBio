"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { validateWorkflowDefinition } from "@/lib/workflows/engine.mjs";
import { classifyEvidenceRecords, summarizeEvidenceRelevance } from "@/lib/evidence-relevance.mjs";

type ProjectInput = {
  title: string;
  objective: string;
  researchQuestion?: string;
  programmeId?: string;
  diseaseInvestigationId?: string;
  domainKey?: "human_disease" | "infectious_disease" | "other_biological";
  populationContext?: string;
  biologicalContext?: string;
  genotypeScope?: string;
  evidenceRefs?: RetrievedEvidence[];
  evidenceRetrievedAt?: string;
};
type FactInput = {
  workflowInstanceId: string;
  factKey: string;
  value: boolean;
  rationale: string;
  evidenceRefs?: Array<Record<string, unknown>>;
};
type StepTransitionInput = {
  workflowInstanceId: string;
  stepId: string;
  status: "in_progress" | "queued" | "running" | "review_required" | "completed" | "failed" | "waived";
  rationale?: string;
  outputLabel?: string;
  outputUrl?: string;
};

async function getContext() {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { error: "Sign in before using research projects and scientific workflows." as const };

  const { data, error } = await supabase.from("organisation_memberships")
    .select("organisation_id").eq("user_id", user.id);
  if (error) return { error: "Could not resolve your research workspace." as const };
  const memberships = (data ?? []) as unknown as { organisation_id: string }[];
  if (!memberships.length) return { error: "No research workspace is linked to this account. Complete workspace onboarding first." as const };
  if (memberships.length !== 1) return { error: "This account belongs to multiple workspaces. Select an active workspace before continuing." as const };
  return { supabase, user, organisationId: memberships[0].organisation_id };
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const factKeyPattern = /^[a-z][a-z0-9_.-]{1,127}$/;

export async function listResearchWorkspace() {
  const c = await getContext();
  if ("error" in c) return { ok: false as const, message: c.error };
  const db = c.supabase as any;

  const [projects, templates, programmes, investigations] = await Promise.all([
    db.from("research_projects").select("*").eq("organisation_id", c.organisationId).order("updated_at", { ascending: false }),
    db.from("scientific_workflow_templates").select("id,workflow_key,version,discipline,title,objective,description,definition,definition_sha256,status,published_at").eq("status", "published").order("discipline").order("title"),
    db.from("programmes").select("id,name").eq("organisation_id", c.organisationId).order("name"),
    db.from("disease_investigations").select("id,name,disease").eq("organisation_id", c.organisationId).order("name"),
  ]);

  const failed = [projects, templates, programmes, investigations].find(result => result.error);
  if (failed) return { ok: false as const, message: "Could not load the research project workspace from Supabase." };
  return {
    ok: true as const,
    projects: projects.data ?? [],
    templates: templates.data ?? [],
    programmes: programmes.data ?? [],
    investigations: investigations.data ?? [],
  };
}

export async function getProjectWorkflowDetails(projectId: string) {
  if (!uuidPattern.test(projectId)) return { ok: false as const, message: "Invalid research project identifier." };
  const c = await getContext();
  if ("error" in c) return { ok: false as const, message: c.error };
  const db = c.supabase as any;

  const { data: project, error: projectError } = await db.from("research_projects")
    .select("*").eq("id", projectId).eq("organisation_id", c.organisationId).maybeSingle();
  if (projectError || !project) return { ok: false as const, message: "Research project not found in your organisation." };

  const { data: workflows, error: workflowError } = await db.from("scientific_workflow_instances")
    .select("*").eq("project_id", projectId).eq("organisation_id", c.organisationId)
    .order("started_at", { ascending: false });
  if (workflowError) return { ok: false as const, message: "Could not load the project's workflow instances." };

  const instances = workflows ?? [];
  if (!instances.length) return { ok: true as const, project, workflows: [], steps: [], facts: [], events: [] };
  const instanceIds = instances.map((item: { id: string }) => item.id);

  const [steps, facts, events] = await Promise.all([
    db.from("scientific_workflow_steps").select("*").eq("organisation_id", c.organisationId)
      .in("workflow_instance_id", instanceIds).order("created_at", { ascending: true }),
    db.from("scientific_workflow_facts").select("*").eq("organisation_id", c.organisationId)
      .in("workflow_instance_id", instanceIds).order("fact_key", { ascending: true }),
    db.from("scientific_workflow_events").select("*").eq("organisation_id", c.organisationId)
      .in("workflow_instance_id", instanceIds).order("occurred_at", { ascending: false }).limit(150),
  ]);
  const failed = [steps, facts, events].find(result => result.error);
  if (failed) return { ok: false as const, message: "Could not load workflow steps, facts or event history." };
  return { ok: true as const, project, workflows: instances, steps: steps.data ?? [], facts: facts.data ?? [], events: events.data ?? [] };
}


export type RetrievedEvidence = {
  source: "Europe PMC" | "PubMed";
  sourceId: string;
  title: string;
  authors: string;
  year: string;
  doi: string | null;
  pmid: string | null;
  abstract: string;
  url: string;
  relevance?: "direct" | "indirect" | "uncertain" | "not_relevant";
  relevanceScore?: number;
  relevanceReasons?: string[];
  relevanceMethod?: string;
  sourceRefs?: Array<{ source: "Europe PMC" | "PubMed"; sourceId: string; url: string }>;
};

const evidenceQueryStopWords = new Set("about above after again against all also among and any are been before between both but can could did does during each few for from further had has have having how into its itself may more most not only other our out over same should some such than that the their them then there these they this those through under until very was were what when where which while who will with within without would your study studies research disease diseases patient patients human humans using use based results result methods method objective analysis evidence investigate investigation role assess assessment candidate potential relevant relevance establish established understanding identify determine evaluate evaluation prevalence clinical manifestations biological mechanisms progression complications opportunities early future therapeutic".split(" "));
const evidenceThemeStopWords = new Set([...evidenceQueryStopWords, "model", "models", "study", "studies", "case", "report", "reports", "review", "reviews", "analysis", "associated", "association", "among", "patients", "patient", "adult", "adults", "children", "child", "new", "novel", "impact", "effect", "effects", "using", "based", "data", "results", "conclusion", "conclusions"]);
function buildEvidenceSearch(description: string, context: { populationContext?: string; biologicalContext?: string } = {}) {
  const searchText = [description, context.populationContext, context.biologicalContext].filter(Boolean).join(" ");
  const normalized = searchText.toLowerCase().replace(/[’']/g, "'");
  const tokens = normalized.match(/[\p{L}\p{N}][\p{L}\p{N}-]{2,}/gu) ?? [];
  const conditionMatches = [...normalized.matchAll(/(?:[a-z][a-z-]*\s+){0,3}(?:disease|disorder|syndrome|infection|cancer|carcinoma|leukaemia|leukemia|lymphoma|malaria|tuberculosis|diabetes|asthma|arthritis|anaemia|anemia|virus|bacterium|bacteria)\b/g)]
    .map(match => match[0].trim());
  const cleanedConditionMatches = conditionMatches.map(value => { const parts = value.split(/\s+/); while (parts.length > 1 && evidenceQueryStopWords.has(parts[0])) parts.shift(); return parts.join(" "); }).filter(value => value.split(/\s+/).length >= 2);
  const conditionPhrase = cleanedConditionMatches.sort((a,b) => b.split(/\s+/).length-a.split(/\s+/).length)[0] ?? "";
  const frequency = new Map<string, number>();
  for (const token of tokens) {
    if (token.length < 4 || evidenceQueryStopWords.has(token) || /^\d+$/.test(token)) continue;
    frequency.set(token, (frequency.get(token) ?? 0) + 1);
  }
  const concepts = [...frequency.entries()].sort((a,b) => b[1]-a[1] || b[0].length-a[0].length).map(([term]) => term).slice(0, 6);
  // All terms come from the researcher's own brief. Run complementary
  // precision and recall passes so an over-specific phrase cannot suppress
  // otherwise relevant literature.
  const expanded = [...new Set(concepts)].slice(0, 8);
  const conceptQuery = expanded.map(term => "TITLE_ABS:" + term).join(" OR ");
  const conditionQuery = conditionPhrase ? 'TITLE_ABS:"' + conditionPhrase.replace(/"/g, "") + '"' : "";
  const queries = [
    conditionQuery && conceptQuery ? conditionQuery + " AND (" + conceptQuery + ")" : "",
    conceptQuery ? "(" + conceptQuery + ")" : "",
    conditionQuery,
  ].filter((query, index, all): query is string => Boolean(query) && all.indexOf(query) === index);
  return { query: queries[0] ?? "", queries, concepts: expanded, conditionPhrase };
}
function buildEvidenceThemes(evidence: RetrievedEvidence[]) {
  const phraseDocuments = new Map<string, Set<number>>();
  evidence.forEach((item, index) => {
    const words = (item.title + " " + item.abstract).toLowerCase().match(/[a-z][a-z0-9-]{3,}/g) ?? [];
    const meaningful = words.filter(word => !evidenceThemeStopWords.has(word) && !/^\d+$/.test(word));
    const phrases = new Set<string>();
    for (let n = 0; n < meaningful.length - 1; n++) {
      phrases.add(meaningful[n] + " " + meaningful[n+1]);
      if (n < meaningful.length - 2) phrases.add(meaningful[n] + " " + meaningful[n+1] + " " + meaningful[n+2]);
    }
    for (const phrase of phrases) {
      const docs = phraseDocuments.get(phrase) ?? new Set<number>();
      docs.add(index);
      phraseDocuments.set(phrase, docs);
    }
  });
  return [...phraseDocuments.entries()].filter(([, docs]) => docs.size >= 2).map(([theme, docs]) => {
    const indexes = [...docs].slice(0, 5);
    return {
      theme,
      supportCount: docs.size,
      supportingEvidence: indexes.map(index => ({ sourceId: evidence[index].sourceId, title: evidence[index].title, url: evidence[index].url, year: evidence[index].year })),
      direction: "Assess whether " + theme + " is relevant to the stated research problem. Examine the biological mechanism, population, measured outcomes and limitations in the supporting studies before defining a research question.",
      evidenceBasis: "This phrase occurs in " + docs.size + " distinct retrieved records. It is a literature-navigation signal, not evidence of causation, clinical benefit or scientific consensus.",
    };
  }).sort((a,b) => b.supportCount-a.supportCount || b.theme.split(" ").length-a.theme.split(" ").length || a.theme.localeCompare(b.theme)).slice(0, 6);
}


function decodeXml(value: string) {
  return value.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)));
}
function xmlText(fragment: string, tag: string) {
  const match = fragment.match(new RegExp("<" + tag + "(?:\\s[^>]*)?>([\\s\\S]*?)<\\/" + tag + ">", "i"));
  return match ? decodeXml(match[1].replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim()) : "";
}
async function fetchLiteratureWithRetry(url: URL, headers: Record<string, string>, timeoutMs: number) {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
      if (response.ok || attempt === 1 || ![429, 500, 502, 503, 504].includes(response.status)) return response;
      const retryHeader = response.headers.get("retry-after");
      const retrySeconds = retryHeader ? Number(retryHeader) : NaN;
      const retryDate = retryHeader && !Number.isFinite(retrySeconds) ? Date.parse(retryHeader) : NaN;
      const waitMs = Number.isFinite(retrySeconds) ? retrySeconds * 1000 : Number.isFinite(retryDate) ? retryDate - Date.now() : 800;
      await new Promise(resolve => setTimeout(resolve, Math.min(1500, Math.max(350, waitMs))));
    } catch (error) {
      lastError = error;
      if (attempt === 1) throw error;
      await new Promise(resolve => setTimeout(resolve, 400));
    }
  }
  if (lastError instanceof Error) throw lastError;
  throw new Error("Literature provider request failed after retry.");
}

async function retrieveFromPubMed(search: ReturnType<typeof buildEvidenceSearch>) {
  const terms = search.concepts.map(term => '"' + term.replace(/"/g, "") + '"[Title/Abstract]');
  const conceptQuery = terms.join(" OR ");
  const conditionQuery = search.conditionPhrase ? '"' + search.conditionPhrase.replace(/"/g, "") + '"[Title/Abstract]' : "";
  // Run complementary precision and recall passes. A strict condition-plus-
  // concepts query must never prevent PubMed from contributing records found
  // by the broader concept or condition-only passes.
  const queries = [
    conditionQuery && conceptQuery ? conditionQuery + " AND (" + conceptQuery + ")" : "",
    conceptQuery ? "(" + conceptQuery + ")" : "",
    conditionQuery,
  ].filter((query, index, all): query is string => Boolean(query) && all.indexOf(query) === index);
  if (!queries.length) return { evidence: [] as RetrievedEvidence[], totalHits: 0, query: "", passCount: 0, failedPassCount: 0, error: "" };

  const base = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/";
  // Prefer the broad concept query. Only run the condition-only fallback when
  // the first pass returns no IDs; parallel E-utilities bursts trigger HTTP 429.
  const preferredQuery = conceptQuery ? "(" + conceptQuery + ")" : conditionQuery;
  const fallbackQuery = conditionQuery && conditionQuery !== preferredQuery ? conditionQuery : "";
  const settled: Array<{ ids: string[]; totalHits: number; error: string }> = [];
  for (const query of [preferredQuery, fallbackQuery].filter(Boolean)) {
    try {
      const searchUrl = new URL("esearch.fcgi", base);
      searchUrl.searchParams.set("db", "pubmed");
      searchUrl.searchParams.set("term", query);
      searchUrl.searchParams.set("retmode", "json");
      searchUrl.searchParams.set("retmax", "50");
      searchUrl.searchParams.set("sort", "relevance");
      const response = await fetchLiteratureWithRetry(searchUrl, { Accept: "application/json" }, 7000);
      if (!response.ok) throw new Error("PubMed search returned HTTP " + response.status);
      const payload = await response.json();
      const ids = Array.isArray(payload?.esearchresult?.idlist)
        ? payload.esearchresult.idlist.map(String).filter((id: string) => /^\d+$/.test(id))
        : [];
      settled.push({ ids, totalHits: Number(payload?.esearchresult?.count ?? 0), error: "" });
      if (ids.length) break;
    } catch (error) {
      settled.push({ ids: [], totalHits: 0, error: error instanceof Error ? error.message : "PubMed search failed" });
    }
    await new Promise(resolve => setTimeout(resolve, 400));
  }

  const ids = [...new Set(settled.flatMap(result => result.ids))].slice(0, 100);
  const totalHits = Math.max(0, ...settled.map(result => result.totalHits));
  if (!ids.length) {
    const errors = settled.map(result => result.error).filter(Boolean);
    return {
      evidence: [] as RetrievedEvidence[], totalHits, query: preferredQuery,
      passCount: settled.length - errors.length, failedPassCount: errors.length,
      error: errors.length ? errors.join("; ") : "",
    };
  }

  let xml: string;
  try {
    const fetchUrl = new URL("efetch.fcgi", base);
    fetchUrl.searchParams.set("db", "pubmed");
    fetchUrl.searchParams.set("id", ids.join(","));
    fetchUrl.searchParams.set("retmode", "xml");
    const fetchResponse = await fetchLiteratureWithRetry(fetchUrl, { Accept: "application/xml,text/xml" }, 9000);
    if (!fetchResponse.ok) throw new Error("PubMed record retrieval returned HTTP " + fetchResponse.status);
    xml = await fetchResponse.text();
  } catch (error) {
    return {
      evidence: [] as RetrievedEvidence[], totalHits, query: queries[0],
      passCount: settled.filter(result => !result.error).length,
      failedPassCount: settled.filter(result => result.error).length + 1,
      error: error instanceof Error ? error.message : "PubMed record retrieval failed",
    };
  }

  const evidence: RetrievedEvidence[] = [];
  for (const match of xml.matchAll(/<PubmedArticle>([\s\S]*?)<\/PubmedArticle>/gi)) {
    const article = match[1];
    const pmid = xmlText(article, "PMID");
    const title = xmlText(article, "ArticleTitle");
    if (!pmid || !title) continue;
    const year = xmlText(article, "Year") || xmlText(article, "MedlineDate");
    const month = xmlText(article, "Month");
    const day = xmlText(article, "Day");
    const publicationDate = [year, month, day].filter(Boolean).join(" ");
    const yearNumber = Number((year.match(/\d{4}/) ?? [])[0]);
    if (Number.isFinite(yearNumber) && yearNumber > new Date().getUTCFullYear()) continue;
    const authorNames = [...article.matchAll(/<Author(?:\s[^>]*)?>([\s\S]*?)<\/Author>/gi)].map(author => {
      const collective = xmlText(author[1], "CollectiveName");
      return collective || [xmlText(author[1], "LastName"), xmlText(author[1], "Initials")].filter(Boolean).join(" ");
    }).filter(Boolean).slice(0, 12);
    const abstractParts = [...article.matchAll(/<AbstractText(?:\s[^>]*)?>([\s\S]*?)<\/AbstractText>/gi)]
      .map(part => decodeXml(part[1].replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim())).filter(Boolean);
    const doiMatch = article.match(/<ArticleId\s+IdType=["']doi["'][^>]*>([\s\S]*?)<\/ArticleId>/i);
    const doi = doiMatch ? decodeXml(doiMatch[1].trim()).toLowerCase() : null;
    evidence.push({
      source: "PubMed", sourceId: "PMID:" + pmid, title, authors: authorNames.join(", "),
      year: publicationDate, doi, pmid, abstract: abstractParts.join(" ").slice(0, 5000),
      url: "https://pubmed.ncbi.nlm.nih.gov/" + encodeURIComponent(pmid) + "/",
      sourceRefs: [{ source: "PubMed", sourceId: "PMID:" + pmid, url: "https://pubmed.ncbi.nlm.nih.gov/" + encodeURIComponent(pmid) + "/" }],
    });
  }
  const errors = settled.map(result => result.error).filter(Boolean);
  return {
    evidence: [...new Map(evidence.map(record => [record.sourceId, record])).values()],
    totalHits, query: queries[0],
    passCount: settled.length - errors.length, failedPassCount: errors.length,
    error: errors.length === settled.length ? errors.join("; ") : "",
  };
}
export async function retrieveResearchEvidence(input: { description: string; programmeId?: string; domainKey?: "human_disease" | "infectious_disease" | "other_biological"; populationContext?: string; biologicalContext?: string }) {
  const description = input.description?.trim();
  if (!description || description.length < 12 || description.length > 4000) return { ok: false as const, message: "Describe the scientific problem in 12–4,000 characters." };
  if (input.programmeId && !uuidPattern.test(input.programmeId)) return { ok: false as const, message: "Invalid programme identifier." };
  const c = await getContext();
  if ("error" in c) return { ok: false as const, message: c.error };
  const db = c.supabase as any;
  if (input.programmeId) {
    const { data, error } = await db.from("programmes").select("id,name").eq("id", input.programmeId).eq("organisation_id", c.organisationId).maybeSingle();
    if (error || !data) return { ok: false as const, message: "The selected programme could not be verified in this workspace." };
  }
  const search = buildEvidenceSearch(description, input);
  if (!search.query || search.concepts.length < 2) return { ok: false as const, message: "The brief did not yield enough specific scientific concepts for a reliable search. Add the condition, affected system or biological process, and intended population." };
  try {
    // Search Europe PMC and PubMed for every brief. Independent providers are
    // queried concurrently so a small result set from one never suppresses
    // useful records from the other.
    const [settledPayloads, pubmedResult] = await Promise.all([
      (async () => {
        const passes: Array<{ query: string; payload: any | null; error: string | null }> = [];
        // Pace a maximum of two complementary passes instead of firing three
        // simultaneous requests at the same provider. This reduces 429s and
        // keeps the full operation inside the serverless request budget.
        for (const query of search.queries.slice(0, 2)) {
          try {
            const url = new URL("https://www.ebi.ac.uk/europepmc/webservices/rest/search");
            url.searchParams.set("query", query);
            url.searchParams.set("format", "json");
            url.searchParams.set("pageSize", "50");
            url.searchParams.set("resultType", "core");
            const response = await fetchLiteratureWithRetry(url, { Accept: "application/json" }, 7000);
            if (!response.ok) passes.push({ query, payload: null, error: "HTTP " + response.status });
            else passes.push({ query, payload: await response.json(), error: null });
          } catch (error) {
            passes.push({ query, payload: null, error: error instanceof Error ? error.message : "Request failed" });
          }
          if (passes.length < Math.min(2, search.queries.length)) await new Promise(resolve => setTimeout(resolve, 350));
        }
        return passes;
      })(),
      (async () => {
        try {
          const result = await retrieveFromPubMed(search);
          return result;
        } catch (error) {
          return { evidence: [] as RetrievedEvidence[], totalHits: 0, query: "", passCount: 0, failedPassCount: 0, error: error instanceof Error ? error.message : "PubMed request failed" };
        }
      })(),
    ]);

    const payloads = settledPayloads.filter((item): item is { query: string; payload: any; error: null } => item.payload !== null);
    const rawResults = payloads.flatMap(({ query, payload }) => {
      const results = Array.isArray(payload?.resultList?.result) ? payload.resultList.result : [];
      return results.map((item: any) => ({ item, matchedQuery: query }));
    });
    const now = Date.now();
    const excludedFutureDates: string[] = [];
    const europePmcEvidence = rawResults.map(({ item }: { item: any; matchedQuery: string }) => {
      const sourceId = String(item.id ?? "");
      const source = String(item.source ?? "MED");
      const pmid = item.pmid ? String(item.pmid) : null;
      const doi = item.doi ? String(item.doi).toLowerCase() : null;
      const publicationDate = String(item.firstPublicationDate ?? "");
      const parsedDate = publicationDate ? Date.parse(publicationDate) : NaN;
      if (Number.isFinite(parsedDate) && parsedDate > now + 86400000) { excludedFutureDates.push(source + ":" + sourceId); return null; }
      const title = String(item.title ?? "").trim();
      if (!sourceId || !title) return null;
      const url = doi ? "https://doi.org/" + encodeURIComponent(doi) : pmid ? "https://pubmed.ncbi.nlm.nih.gov/" + encodeURIComponent(pmid) + "/" : "https://europepmc.org/article/" + encodeURIComponent(source) + "/" + encodeURIComponent(sourceId);
      return {
        source: "Europe PMC" as const, sourceId: source + ":" + sourceId, title,
        authors: String(item.authorString ?? ""), year: publicationDate || String(item.pubYear ?? ""),
        doi, pmid, abstract: String(item.abstractText ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 5000),
        url, sourceRefs: [{ source: "Europe PMC" as const, sourceId: source + ":" + sourceId, url }],
      } satisfies RetrievedEvidence;
    }).filter((item): item is NonNullable<typeof item> => item !== null);

    const allRecords = [...europePmcEvidence, ...pubmedResult.evidence];
    const merged = new Map<string, RetrievedEvidence>();
    const aliases = new Map<string, string>();
    const normalizeTitle = (value: string) => value.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/g, " ").trim();
    for (const record of allRecords) {
      const keys = [
        record.doi ? "doi:" + record.doi.toLowerCase() : "",
        record.pmid ? "pmid:" + record.pmid : "",
        "title:" + normalizeTitle(record.title) + ":" + String(record.year).match(/\d{4}/)?.[0],
      ].filter(Boolean);
      const existingKey = keys.map(key => aliases.get(key) ?? (merged.has(key) ? key : "")).find(Boolean);
      const key = existingKey || keys[0] || "title:" + normalizeTitle(record.title);
      const existing = merged.get(key);
      if (!existing) {
        merged.set(key, { ...record, sourceRefs: record.sourceRefs?.length ? record.sourceRefs : [{ source: record.source, sourceId: record.sourceId, url: record.url }] });
      } else {
        const sourceRefs = [...(existing.sourceRefs ?? []), ...(record.sourceRefs ?? [{ source: record.source, sourceId: record.sourceId, url: record.url }])];
        const uniqueRefs = [...new Map(sourceRefs.map(ref => [ref.source + ":" + ref.sourceId, ref])).values()];
        merged.set(key, {
          ...existing,
          authors: existing.authors || record.authors,
          year: existing.year || record.year,
          doi: existing.doi || record.doi,
          pmid: existing.pmid || record.pmid,
          abstract: existing.abstract || record.abstract,
          url: existing.url || record.url,
          sourceRefs: uniqueRefs,
        });
      }
      for (const alias of keys) aliases.set(alias, key);
    }
    const evidence: RetrievedEvidence[] = classifyEvidenceRecords([...merged.values()].slice(0, 100), {
      description, domainKey: input.domainKey, populationContext: input.populationContext, biologicalContext: input.biologicalContext,
    });
    if (!evidence.length) {
      const europePmcErrors = settledPayloads.map(item => item.error).filter(Boolean);
      const europePmcStatus = europePmcErrors.length ? europePmcErrors.join("; ") : "no matching records";
      const pubmedStatus = pubmedResult.error || "no matching records";
      return { ok: false as const, message: "No records were retrieved from either literature provider. Europe PMC: " + europePmcStatus + ". PubMed: " + pubmedStatus + ". Your brief is retained; no project was created. Retry later or refine the search." };
    }
    const relevanceSummary = summarizeEvidenceRelevance(evidence);
    const evidenceThemes = buildEvidenceThemes(evidence.filter(record => record.relevance === "direct" || record.relevance === "indirect"));
    const uniqueCountForProvider = (provider: "Europe PMC" | "PubMed") =>
      new Set(evidence.flatMap(record => (record.sourceRefs ?? []).filter(ref => ref.source === provider).map(ref => ref.sourceId))).size;
    const sources = [
      { provider: "Europe PMC", retrievedCount: uniqueCountForProvider("Europe PMC"), totalHits: Math.max(0, ...payloads.map(({ payload }: { payload: any }) => Number(payload?.hitCount ?? 0))), passCount: payloads.length, failedPassCount: settledPayloads.length - payloads.length, error: settledPayloads.every(item => item.error) ? settledPayloads.map(item => item.error).filter(Boolean).join("; ") : "" },
      { provider: "PubMed", retrievedCount: uniqueCountForProvider("PubMed"), totalHits: pubmedResult.totalHits, passCount: pubmedResult.passCount, failedPassCount: pubmedResult.failedPassCount, error: pubmedResult.error },
    ];
    return {
      ok: true as const, query: search.query, searchQueries: search.queries, searchConcepts: search.concepts, conditionPhrase: search.conditionPhrase,
      retrievedAt: new Date().toISOString(),
      source: sources.filter(item => item.retrievedCount > 0).map(item => item.provider).join(" + "),
      sources, fallbackUsed: false, fallbackQuery: pubmedResult.query,
      totalHits: sources.reduce((total, item) => total + item.totalHits, 0),
      searchPassCount: payloads.length, failedSearchPassCount: settledPayloads.length - payloads.length,
      evidence, evidenceThemes, relevanceSummary, relevanceMethod: "transparent-context-v1", excludedFutureDateCount: excludedFutureDates.length,
      message: "",
    };
  } catch (error) {
    return { ok: false as const, message: "Literature retrieval could not be completed. " + (error instanceof Error ? error.message : "An unexpected error occurred.") + " Your research brief has been retained; no project was created." };
  }
}

async function persistProjectLiterature(input: {
  db: any; organisationId: string; userId: string; projectId: string;
  evidence: RetrievedEvidence[]; searchContext: Record<string, unknown>;
}) {
  const unique = new Map<string, RetrievedEvidence>();
  for (const item of input.evidence) {
    const key = item.doi ? "doi:" + item.doi.toLowerCase()
      : item.pmid ? "pmid:" + item.pmid
      : "url:" + item.url;
    if (!unique.has(key)) unique.set(key, item);
  }
  const evidence = [...unique.values()];
  if (!evidence.length) return { count: 0, warning: "No literature records were available to register." };

  const { data: existing, error: existingError } = await input.db.from("literature_sources")
    .select("id,title,doi,pmid,source_url").eq("organisation_id", input.organisationId).limit(10000);
  if (existingError) return { count: 0, warning: "Project saved, but the literature library could not be checked: " + existingError.message };

  const byIdentity = new Map<string, string>();
  for (const row of existing ?? []) {
    if (row.doi) byIdentity.set("doi:" + String(row.doi).toLowerCase(), row.id);
    if (row.pmid) byIdentity.set("pmid:" + String(row.pmid), row.id);
    if (row.source_url) byIdentity.set("url:" + String(row.source_url), row.id);
  }

  const missing = evidence.filter(item => {
    const key = item.doi ? "doi:" + item.doi.toLowerCase() : item.pmid ? "pmid:" + item.pmid : "url:" + item.url;
    return !byIdentity.has(key);
  });
  if (missing.length) {
    const rows = missing.map(item => ({
      organisation_id: input.organisationId,
      title: item.title,
      authors: item.authors || null,
      publication_year: Number(String(item.year ?? "").match(/[0-9]{4}/)?.[0]) || null,
      abstract: item.abstract || null,
      doi: item.doi || null,
      pmid: item.pmid || null,
      source_url: item.url,
      source_classification: "published_literature",
      metadata: {
        provider: item.source,
        source_id: item.sourceId,
        source_refs: item.sourceRefs ?? [],
        relevance: item.relevance ?? "uncertain",
        relevance_score: item.relevanceScore ?? null,
        relevance_method: item.relevanceMethod ?? "transparent-context-v1",
        relevance_reasons: item.relevanceReasons ?? [],
      },
      created_by: input.userId,
    }));
    const { data: inserted, error: insertError } = await input.db.from("literature_sources")
      .insert(rows).select("id,title,doi,pmid,source_url");
    if (insertError) {
      // A concurrent project may have registered the same DOI/PMID. Re-read
      // the library and continue only if every source can now be resolved.
      const { data: refreshed, error: refreshError } = await input.db.from("literature_sources")
        .select("id,title,doi,pmid,source_url").eq("organisation_id", input.organisationId).limit(10000);
      if (refreshError) return { count: 0, warning: "Project saved, but literature registration failed: " + insertError.message };
      for (const row of refreshed ?? []) {
        if (row.doi) byIdentity.set("doi:" + String(row.doi).toLowerCase(), row.id);
        if (row.pmid) byIdentity.set("pmid:" + String(row.pmid), row.id);
        if (row.source_url) byIdentity.set("url:" + String(row.source_url), row.id);
      }
    } else {
      for (const row of inserted ?? []) {
        if (row.doi) byIdentity.set("doi:" + String(row.doi).toLowerCase(), row.id);
        if (row.pmid) byIdentity.set("pmid:" + String(row.pmid), row.id);
        if (row.source_url) byIdentity.set("url:" + String(row.source_url), row.id);
      }
    }
  }

  const links = evidence.flatMap(item => {
    const key = item.doi ? "doi:" + item.doi.toLowerCase() : item.pmid ? "pmid:" + item.pmid : "url:" + item.url;
    const literatureSourceId = byIdentity.get(key);
    return literatureSourceId ? [{
      organisation_id: input.organisationId,
      project_id: input.projectId,
      literature_source_id: literatureSourceId,
      relevance: item.relevance ?? "uncertain",
      relevance_score: item.relevanceScore ?? null,
      relevance_method: item.relevanceMethod ?? "transparent-context-v1",
      relevance_reasons: item.relevanceReasons ?? [],
      search_context: input.searchContext,
      linked_by: input.userId,
    }] : [];
  });
  if (links.length !== evidence.length) {
    return { count: links.length, warning: "Only " + links.length + " of " + evidence.length + " retrieved sources could be resolved to library records." };
  }
  const { error: linkError } = await input.db.from("research_project_literature_sources")
    .upsert(links, { onConflict: "project_id,literature_source_id", ignoreDuplicates: true });
  if (linkError) return { count: 0, warning: "Literature records were registered, but project-to-library linking failed: " + linkError.message };
  return { count: links.length, warning: "" };
}

export async function createResearchProject(input: ProjectInput) {
  if (!input.title?.trim() || input.title.trim().length < 2 || input.title.trim().length > 240) {
    return { ok: false as const, message: "Project title must contain 2–240 characters." };
  }
  if (!input.objective?.trim() || input.objective.trim().length < 2 || input.objective.trim().length > 4000) {
    return { ok: false as const, message: "Research brief must contain 2–4,000 characters." };
  }
  const researchQuestion = input.researchQuestion?.trim() ?? "";
  if (researchQuestion.length < 1 || researchQuestion.length > 1200) {
    return { ok: false as const, message: "Research question must contain 1–1,200 characters." };
  }
  if (input.programmeId && !uuidPattern.test(input.programmeId)) return { ok: false as const, message: "Invalid programme identifier." };
  if (input.diseaseInvestigationId && !uuidPattern.test(input.diseaseInvestigationId)) return { ok: false as const, message: "Invalid disease investigation identifier." };
  const evidenceRefs = Array.isArray(input.evidenceRefs) ? input.evidenceRefs.slice(0, 100).filter(ref => (ref?.source === "Europe PMC" || ref?.source === "PubMed") && typeof ref.sourceId === "string" && ref.sourceId.length <= 80 && typeof ref.title === "string" && ref.title.length <= 2000 && typeof ref.url === "string" && /^https:\/\/(?:doi\.org|pubmed\.ncbi\.nlm\.nih\.gov|europepmc\.org)\//i.test(ref.url) && (!ref.sourceRefs || (Array.isArray(ref.sourceRefs) && ref.sourceRefs.length <= 4 && ref.sourceRefs.every(source => (source.source === "Europe PMC" || source.source === "PubMed") && typeof source.sourceId === "string" && typeof source.url === "string" && /^https:\/\/(?:doi\.org|pubmed\.ncbi\.nlm\.nih\.gov|europepmc\.org)\//i.test(source.url))))) : [];
  if (!evidenceRefs.length) return { ok: false as const, message: "At least one valid Europe PMC or PubMed source record is required before project approval." };
  if (!input.evidenceRetrievedAt || !Number.isFinite(Date.parse(input.evidenceRetrievedAt))) return { ok: false as const, message: "The evidence retrieval timestamp is missing or invalid. Retrieve the evidence again." };

  const c = await getContext();
  if ("error" in c) return { ok: false as const, message: c.error };
  const db = c.supabase as any;
  const { data, error } = await db.from("research_projects").insert({
    organisation_id: c.organisationId,
    created_by: c.user.id,
    title: input.title.trim(),
    objective: input.objective.trim(),
    research_question: input.researchQuestion?.trim() || null,
    programme_id: input.programmeId || null,
    disease_investigation_id: input.diseaseInvestigationId || null,
    status: "active",
    metadata: {
      research_domain: input.domainKey || "other_biological",
      population_context: input.populationContext?.trim() || null,
      biological_context: input.biologicalContext?.trim() || null,
      genotype_scope: input.genotypeScope?.trim() || null,
      evidence_sources: evidenceRefs,
      evidence_retrieved_at: input.evidenceRetrievedAt,
      evidence_relevance_summary: summarizeEvidenceRelevance(evidenceRefs),
      evidence_relevance_method: "transparent-context-v1",
      evidence_search_context: { research_domain: input.domainKey || "other_biological", population_context: input.populationContext?.trim() || null, biological_context: input.biologicalContext?.trim() || null },
    },
  }).select("*").single();
  if (error) return { ok: false as const, message: "Could not create the research project. Check your organisation role and linked records." };
  const literatureSync = await persistProjectLiterature({
    db,
    organisationId: c.organisationId,
    userId: c.user.id,
    projectId: data.id,
    evidence: evidenceRefs,
    searchContext: {
      research_domain: input.domainKey || "other_biological",
      population_context: input.populationContext?.trim() || null,
      biological_context: input.biologicalContext?.trim() || null,
      genotype_scope: input.genotypeScope?.trim() || null,
      retrieved_at: input.evidenceRetrievedAt,
    },
  });
  revalidatePath("/research-projects");
  revalidatePath("/literature-sources");
  return {
    ok: true as const,
    project: data,
    literatureSyncedCount: literatureSync.count,
    literatureSyncWarning: literatureSync.warning || null,
  };
}

export async function startScientificWorkflow(projectId: string, templateId: string) {
  if (!uuidPattern.test(projectId) || !uuidPattern.test(templateId)) {
    return { ok: false as const, message: "Invalid project or workflow template identifier." };
  }
  const c = await getContext();
  if ("error" in c) return { ok: false as const, message: c.error };
  const db = c.supabase as any;

  const [projectResult, templateResult] = await Promise.all([
    db.from("research_projects").select("id,organisation_id").eq("id", projectId)
      .eq("organisation_id", c.organisationId).maybeSingle(),
    db.from("scientific_workflow_templates").select("*").eq("id", templateId)
      .eq("status", "published").maybeSingle(),
  ]);
  if (projectResult.error || !projectResult.data) return { ok: false as const, message: "Research project not found in your organisation." };
  if (templateResult.error || !templateResult.data) return { ok: false as const, message: "Published workflow template not found." };

  const template = templateResult.data;
  const validation = validateWorkflowDefinition(template.definition);
  if (!validation.valid) return { ok: false as const, message: "This workflow template failed structural validation and cannot be started." };

  const { data, error } = await db.from("scientific_workflow_instances").insert({
    organisation_id: c.organisationId,
    project_id: projectId,
    template_id: template.id,
    template_key: template.workflow_key,
    template_version: template.version,
    definition_snapshot: template.definition,
    started_by: c.user.id,
    metadata: {},
  }).select("id").single();
  if (error || !data) return { ok: false as const, message: "Could not start the workflow. Its template, project ownership or organisation permissions may be invalid." };

  const { data: createdSteps, error: stepError } = await db.from("scientific_workflow_steps")
    .select("id").eq("organisation_id", c.organisationId).eq("workflow_instance_id", data.id);
  if (stepError || (createdSteps ?? []).length !== template.definition.steps.length) {
    return { ok: false as const, message: "The workflow instance was created, but its step-set verification did not match the published template. Do not start a duplicate; reload the project and inspect its workflow." };
  }
  revalidatePath("/research-projects");
  return { ok: true as const, workflowInstanceId: data.id };
}

export async function recordScientificWorkflowFact(input: FactInput) {
  if (!uuidPattern.test(input.workflowInstanceId) || !factKeyPattern.test(input.factKey)) {
    return { ok: false as const, message: "Invalid workflow instance or fact key." };
  }
  if (typeof input.value !== "boolean" || !input.rationale?.trim() || input.rationale.trim().length < 3 || input.rationale.trim().length > 2000) {
    return { ok: false as const, message: "Record an explicit Yes/No finding and a rationale of 3–2,000 characters." };
  }
  const evidenceRefs = input.evidenceRefs ?? [];
  if (!Array.isArray(evidenceRefs) || evidenceRefs.length > 10 || evidenceRefs.some(ref => !ref || typeof ref !== "object")) {
    return { ok: false as const, message: "Evidence references must be a list of up to 10 structured references." };
  }
  if (evidenceRefs.some(ref => ref.type === "external_url" && (typeof ref.url !== "string" || !/^https?:\/\//i.test(ref.url)))) {
    return { ok: false as const, message: "External evidence references must use HTTP or HTTPS URLs." };
  }

  const c = await getContext();
  if ("error" in c) return { ok: false as const, message: c.error };
  const db = c.supabase as any;
  const { data: instance } = await db.from("scientific_workflow_instances").select("id")
    .eq("id", input.workflowInstanceId).eq("organisation_id", c.organisationId).maybeSingle();
  if (!instance) return { ok: false as const, message: "Workflow instance not found in your organisation." };

  const { error } = await db.from("scientific_workflow_facts").upsert({
    organisation_id: c.organisationId,
    workflow_instance_id: input.workflowInstanceId,
    fact_key: input.factKey,
    value: input.value,
    rationale: input.rationale.trim(),
    evidence_refs: evidenceRefs,
    recorded_by: c.user.id,
  }, { onConflict: "workflow_instance_id,fact_key" });
  if (error) return { ok: false as const, message: "Could not save this workflow fact. Check your organisation role and the fact format." };
  revalidatePath("/research-projects");
  return { ok: true as const };
}

export async function transitionScientificWorkflowStep(input: StepTransitionInput) {
  if (!uuidPattern.test(input.workflowInstanceId) || !uuidPattern.test(input.stepId)) {
    return { ok: false as const, message: "Invalid workflow instance or step identifier." };
  }
  if (input.status === "completed" && !input.outputLabel?.trim()) {
    return { ok: false as const, message: "A completed step must include a traceable output description." };
  }
  if (input.status === "failed" && (input.rationale?.trim().length ?? 0) < 8) {
    return { ok: false as const, message: "Record at least 8 characters explaining why the step failed." };
  }
  if (input.status === "waived" && (input.rationale?.trim().length ?? 0) < 8) {
    return { ok: false as const, message: "A waiver requires a documented rationale of at least 8 characters." };
  }
  if (input.outputUrl && !/^https?:\/\//i.test(input.outputUrl.trim())) {
    return { ok: false as const, message: "Output URL must use HTTP or HTTPS." };
  }

  const c = await getContext();
  if ("error" in c) return { ok: false as const, message: c.error };
  const db = c.supabase as any;
  const { data: step, error: stepError } = await db.from("scientific_workflow_steps").select("*")
    .eq("id", input.stepId).eq("workflow_instance_id", input.workflowInstanceId)
    .eq("organisation_id", c.organisationId).maybeSingle();
  if (stepError || !step) return { ok: false as const, message: "Workflow step not found in your organisation." };

  const update: Record<string, unknown> = {
    status: input.status,
    waiver_rationale: input.status === "waived" ? input.rationale?.trim() : null,
    failure_rationale: input.status === "failed" ? input.rationale?.trim() : null,
  };
  if (input.status === "completed") {
    const ref: Record<string, unknown> = { type: "workflow_note", label: input.outputLabel!.trim() };
    if (input.outputUrl?.trim()) ref.url = input.outputUrl.trim();
    update.output_refs = [...((step.output_refs as Record<string, unknown>[]) ?? []), ref];
  }

  const { data, error } = await db.from("scientific_workflow_steps").update(update)
    .eq("id", input.stepId).eq("workflow_instance_id", input.workflowInstanceId)
    .eq("organisation_id", c.organisationId).select("*").maybeSingle();
  if (error || !data) return { ok: false as const, message: error?.message || "The workflow transition was not accepted. Check its prerequisites, current state and your organisation role." };
  revalidatePath("/research-projects");
  return { ok: true as const, step: data };
}
