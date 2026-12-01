import unittest
from population_coverage import calculate_population_coverage

class PopulationCoverageTests(unittest.TestCase):
    def test_single_locus_hardy_weinberg_coverage(self):
        result = calculate_population_coverage({
            "frequency_source": "synthetic test frequencies v1",
            "epitopes": [{"sequence": "ABCDEFGHI", "alleles": ["HLA-A*02:01"]}],
            "populations": [{"name": "Test population", "allele_frequencies": {"HLA-A*02:01": 0.2}}],
        })
        self.assertAlmostEqual(result["population_results"][0]["estimated_coverage_percent"], 36.0, places=4)

    def test_combines_independent_loci(self):
        result = calculate_population_coverage({
            "frequency_source": "synthetic test frequencies v1",
            "epitopes": [{"sequence": "ABCDEFGHI", "alleles": ["HLA-A*02:01", "HLA-B*07:02"]}],
            "populations": [{"name": "Test population", "allele_frequencies": {"HLA-A*02:01": 0.2, "HLA-B*07:02": 0.1}}],
        })
        self.assertAlmostEqual(result["population_results"][0]["estimated_coverage_percent"], 48.16, places=4)

    def test_rejects_invalid_frequency(self):
        with self.assertRaisesRegex(ValueError, "between 0 and 1"):
            calculate_population_coverage({"frequency_source":"test","epitopes":[{"alleles":["HLA-A*02:01"]}],"populations":[{"name":"x","allele_frequencies":{"HLA-A*02:01":1.2}}]})

    def test_rejects_overfull_locus(self):
        with self.assertRaisesRegex(ValueError, "exceeds 1.0"):
            calculate_population_coverage({"frequency_source":"test","epitopes":[{"alleles":["HLA-A*02:01","HLA-A*02:02"]}],"populations":[{"name":"x","allele_frequencies":{"HLA-A*02:01":0.7,"HLA-A*02:02":0.5}}]})

if __name__ == "__main__": unittest.main()
