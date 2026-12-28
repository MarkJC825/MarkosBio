import unittest

from rdkit import Chem

from app.ligand_preparation import prepare_ligand


class LigandPreparationRegressionTests(unittest.TestCase):
    # Representative structures from the programme's real 62-compound library:
    # aromatic heterocycles, ionisable groups, halogens and larger flexible ligands.
    CASES = [
        ("ASPIRIN", "CC(=O)Oc1ccccc1C(=O)O"),
        ("ATENOLOL", "CC(C)NCC(O)COc1ccc(CC(N)=O)cc1"),
        ("TRIFLUOPERAZINE", "CN1CCN(CCCN2c3ccccc3Sc3ccc(C(F)(F)F)cc32)CC1"),
        ("SULFASALAZINE", "O=C(O)c1cc(/N=N/c2ccc(S(=O)(=O)Nc3ccccn3)cc2)ccc1O"),
        ("ACETAZOLAMIDE", "CC(=O)Nc1nnc(S(N)(=O)=O)s1"),
        ("CIPROFLOXACIN", "O=C(O)c1cn(C2CC2)c2cc(N3CCNCC3)c(F)cc2c1=O"),
        ("EPIRUBICIN", "COc1cccc2c1C(=O)c1c(O)c3c(c(O)c1C2=O)C[C@@](O)(C(=O)CO)C[C@@H]3O[C@H]1C[C@H](N)[C@@H](O)[C@H](C)O1"),
    ]

    def test_real_registry_ligands_produce_complete_pdbqt(self):
        for name, smiles in self.CASES:
            with self.subTest(ligand=name):
                molecule = Chem.MolFromSmiles(smiles)
                self.assertIsNotNone(molecule, f"{name} should parse with RDKit")
                result = prepare_ligand(molecule, 2026)
                lines = result.pdbqt.splitlines()
                atoms = [line for line in lines if line.startswith(("ATOM  ", "HETATM"))]
                self.assertTrue(atoms, f"{name} has no PDBQT atom records")
                self.assertIn("ROOT", lines, f"{name} has no PDBQT ROOT")
                self.assertIn("ENDROOT", lines, f"{name} has no PDBQT ENDROOT")
                self.assertTrue(any(line.startswith("TORSDOF ") for line in lines), f"{name} has no TORSDOF")
                self.assertTrue(result.mol_block)
                self.assertGreaterEqual(len(result.attempts), 1)


if __name__ == "__main__":
    unittest.main()
