import math
import re
from typing import Any

ALLELE = re.compile(r"^HLA-([A-Z0-9]+)\\*([0-9]{2,3}:[0-9]{2,3})$")

def calculate_population_coverage(snapshot: dict[str, Any]) -> dict[str, Any]:
    epitopes = snapshot.get("epitopes")
    populations = snapshot.get("populations")
    source = str(snapshot.get("frequency_source", "")).strip()
    if not source:
        raise ValueError("frequency_source must identify the source and version of the supplied allele-frequency data.")
    if not isinstance(epitopes, list) or not epitopes or len(epitopes) > 500:
        raise ValueError("Provide 1 to 500 epitope records.")
    if not isinstance(populations, list) or not populations or len(populations) > 100:
        raise ValueError("Provide 1 to 100 population frequency datasets.")
    restricted: set[str] = set()
    for index, epitope in enumerate(epitopes):
        if not isinstance(epitope, dict) or not isinstance(epitope.get("alleles"), list) or not epitope["alleles"]:
            raise ValueError(f"Epitope {index + 1} must include a non-empty alleles list.")
        for raw in epitope["alleles"]:
            allele = str(raw).strip().upper()
            if not ALLELE.fullmatch(allele):
                raise ValueError(f"Unsupported HLA allele format: {allele}")
            restricted.add(allele)
    results = []
    for population in populations:
        if not isinstance(population, dict) or not str(population.get("name", "")).strip():
            raise ValueError("Every population must have a name.")
        frequencies = population.get("allele_frequencies")
        if not isinstance(frequencies, dict) or not frequencies:
            raise ValueError(f"Population {population.get('name')} needs an allele_frequencies object.")
        by_locus: dict[str, float] = {}
        used: dict[str, dict[str, float]] = {}
        for raw_allele, raw_frequency in frequencies.items():
            allele = str(raw_allele).strip().upper()
            match = ALLELE.fullmatch(allele)
            if not match:
                raise ValueError(f"Unsupported HLA allele format in population data: {allele}")
            if isinstance(raw_frequency, bool) or not isinstance(raw_frequency, (int, float)) or not math.isfinite(float(raw_frequency)) or not 0 <= float(raw_frequency) <= 1:
                raise ValueError(f"Frequency for {allele} must be between 0 and 1.")
            if allele in restricted and raw_frequency > 0:
                locus = match.group(1)
                used.setdefault(locus, {})[allele] = float(raw_frequency)
                by_locus[locus] = by_locus.get(locus, 0.0) + float(raw_frequency)
        locus_results = []
        nonresponse_probability = 1.0
        for locus, frequency in sorted(by_locus.items()):
            if frequency > 1.0 + 1e-9:
                raise ValueError(f"Summed restricting allele frequency for HLA-{locus} exceeds 1.0 in population {population['name']}.")
            frequency = min(1.0, frequency)
            locus_coverage = 1.0 - (1.0 - frequency) ** 2
            nonresponse_probability *= (1.0 - locus_coverage)
            locus_results.append({"locus": "HLA-" + locus, "restricting_allele_frequency": round(frequency, 6),
                                  "estimated_locus_coverage_percent": round(locus_coverage * 100, 4),
                                  "alleles_in_frequency_data": used[locus]})
        coverage = (1.0 - nonresponse_probability) * 100.0
        results.append({"population": str(population["name"]), "estimated_coverage_percent": round(coverage, 4),
                        "loci_evaluated": locus_results, "alleles_with_nonzero_frequency": sum(len(x["alleles_in_frequency_data"]) for x in locus_results)})
    return {"method": "Hardy-Weinberg independent-locus approximation", "frequency_source": source,
            "epitope_count": len(epitopes), "unique_restricting_allele_count": len(restricted),
            "population_results": results, "assumptions": [
                "Each supplied allele frequency is treated as a population allele frequency under Hardy-Weinberg equilibrium.",
                "Within each locus, frequencies of distinct restricting alleles are summed; the probability of at least one copy is 1-(1-p)^2.",
                "Loci are treated as independent. Haplotype linkage disequilibrium, population substructure and uncertainty in frequency estimates are not modelled.",
                "This is not the official IEDB Population Coverage implementation and does not calculate PC90 or mean epitope hits.",
                "Coverage estimates depend on the completeness and representativeness of the supplied allele-frequency data."
            ]}
