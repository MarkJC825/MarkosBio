const STOP = new Set(("a an and are as at be been being by can could did do does for from had has have having how i in into is it its may might of on or our should that the their them then there these this those to was were what when where which while who will with within without you your study studies research evidence investigate investigation objective question assess assessment determine evaluate identify establish role effect effects impact associated association using use based result results method methods patient patients human humans clinical biological disease diseases condition conditions prevalence manifestations progression complications early future therapeutic detection associated association").split(/\s+/));
const ANIMAL_TERMS = new Set(("animal animals mouse mice murine rat rats rodent rodents canine dog dogs feline cat cats rabbit rabbits porcine pig pigs ovine sheep bovine cattle zebrafish drosophila macaque monkey monkeys primate primates").split(/\s+/));

export function tokenizeEvidenceText(value = "") {
  return [...new Set(String(value).toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").match(/[a-z][a-z0-9-]{2,}/g) ?? [])]
    .filter(token => !STOP.has(token) && !/^\d+$/.test(token));
}

function overlapCount(needles, haystack) {
  const set = new Set(haystack);
  return needles.reduce((count, term) => count + (set.has(term) ? 1 : 0), 0);
}

function phraseMatches(phrase, text) {
  const normalizedPhrase = String(phrase ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const normalizedText = String(text ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ");
  if (!normalizedPhrase) return false;
  if (normalizedText.includes(normalizedPhrase)) return true;
  const terms = tokenizeEvidenceText(normalizedPhrase);
  return terms.length >= 2 && terms.every(term => normalizedText.split(" ").includes(term));
}

export function classifyEvidenceRecords(records, context = {}) {
  const objective = String(context.description ?? "");
  const population = String(context.populationContext ?? "");
  const biology = String(context.biologicalContext ?? "");
  const domain = String(context.domainKey ?? "other_biological");
  const conditionPhrases = [...new Set(
    (objective + " " + biology).match(/(?:[a-z][a-z-]*\s+){0,3}(?:disease|disorder|syndrome|infection|cancer|carcinoma|leukaemia|leukemia|lymphoma|malaria|tuberculosis|diabetes|asthma|arthritis|anaemia|anemia|virus|bacterium|bacteria)\b/gi) ?? []
  )].map(value => value.trim()).filter(value => tokenizeEvidenceText(value).length >= 2);
  const conditionTerms = tokenizeEvidenceText(conditionPhrases.join(" "));
  const focusTerms = tokenizeEvidenceText(objective + " " + biology).filter(term => !conditionTerms.includes(term));
  const populationTerms = tokenizeEvidenceText(population);
  const humanPopulation = /human|people|person|patient|adult|child|children|infant|paediatric|pediatric/i.test(population + " " + objective);
  const classified = records.map(record => {
    const text = String(record.title ?? "") + " " + String(record.abstract ?? "");
    const tokens = tokenizeEvidenceText(text);
    const conditionHits = overlapCount(conditionTerms, tokens);
    const focusHits = overlapCount(focusTerms, tokens);
    const populationHits = overlapCount(populationTerms, tokens);
    const conditionPhraseMatch = conditionPhrases.some(phrase => phraseMatches(phrase, text));
    const animalModel = [...ANIMAL_TERMS].some(term => new RegExp("\\b" + term + "\\b", "i").test(text));
    const hasAbstract = String(record.abstract ?? "").trim().length >= 40;
    const conditionMatch = conditionPhraseMatch || (conditionTerms.length >= 2 && conditionHits >= Math.min(2, conditionTerms.length));
    let relevance = "not_relevant";
    let relevanceScore = 0;
    const reasons = [];
    if (conditionMatch) { relevanceScore += conditionPhraseMatch ? 5 : 4; reasons.push("Matches the stated condition or disease context"); }
    else if (conditionHits > 0) { relevanceScore += 2; reasons.push("Partial match to condition terminology"); }
    if (focusHits >= 2) { relevanceScore += 3; reasons.push("Matches the biological focus"); }
    else if (focusHits > 0) { relevanceScore += 1; reasons.push("Partial match to biological focus"); }
    if (populationTerms.length && populationHits > 0) { relevanceScore += 1; reasons.push("Contains population-context terms"); }
    if (animalModel) reasons.push("Animal-model terminology detected; not direct human evidence");
    if (!hasAbstract) reasons.push("Abstract unavailable; relevance is title-based");
    if (domain === "human_disease" && humanPopulation && animalModel) {
      relevance = conditionMatch && focusHits > 0 ? "indirect" : "uncertain";
    } else if (conditionMatch && (focusHits > 0 || focusTerms.length === 0) && (!populationTerms.length || populationHits > 0) && !animalModel) {
      relevance = "direct";
    } else if ((conditionMatch && (focusHits > 0 || animalModel)) || (focusHits >= 2 && (!humanPopulation || !animalModel))) {
      relevance = "indirect";
    } else if (conditionHits > 0 || focusHits > 0 || !hasAbstract) {
      relevance = "uncertain";
    }
    if (!hasAbstract && relevance === "direct") { relevance = "uncertain"; reasons.push("Title-only record requires abstract or full-text confirmation"); }
    if (relevance === "not_relevant") reasons.push("Does not match enough of the stated condition and biological focus");
    if (relevance === "uncertain") reasons.push("Needs human review because the available metadata is incomplete or only partially matches");
    return { ...record, relevance, relevanceScore, relevanceReasons: reasons, relevanceMethod: "transparent-context-v1" };
  });
  const rank = { direct: 0, indirect: 1, uncertain: 2, not_relevant: 3 };
  return classified.sort((a, b) => rank[a.relevance] - rank[b.relevance] || b.relevanceScore - a.relevanceScore);
}

export function summarizeEvidenceRelevance(records = []) {
  return records.reduce((summary, record) => {
    const key = ["direct", "indirect", "uncertain", "not_relevant"].includes(record.relevance) ? record.relevance : "uncertain";
    summary[key] += 1;
    return summary;
  }, { direct: 0, indirect: 0, uncertain: 0, not_relevant: 0 });
}
