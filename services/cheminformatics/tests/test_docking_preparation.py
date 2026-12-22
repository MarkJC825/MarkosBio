import unittest
from pathlib import Path
import tempfile

from app import docking


def atom_line(serial: int, atom: str, altloc: str = " ", occupancy: float = 1.0, x: float = 0.0, residue_number: int = 1) -> str:
    return (
        f"ATOM  {serial:5d} {atom:<4s}{altloc}ALA A{residue_number:4d}    "
        f"{x:8.3f}{0.0:8.3f}{0.0:8.3f}{occupancy:6.2f}{20.0:6.2f}          "
        f"{atom[0]:>2s}  "
    )


class ReceptorPreparationTests(unittest.TestCase):
    def test_alternate_locations_choose_highest_occupancy_and_clear_altloc(self):
        lines = [
            atom_line(1, "CA", "A", 0.40, 1.0),
            atom_line(2, "CA", "B", 0.60, 2.0),
            atom_line(3, "N", " ", 1.00, 3.0),
        ]
        selected, residues, removed = docking._select_chain_atom_records(lines, "A")
        self.assertEqual(len(selected), 2)
        ca = next(line for line in selected if line[12:16].strip() == "CA")
        self.assertEqual(float(ca[30:38]), 2.0)
        self.assertEqual(ca[16:17], " ")
        self.assertEqual(len(residues), 1)
        self.assertEqual(removed, 1)

    def test_blank_altloc_is_preferred_over_alternate_records(self):
        lines = [
            atom_line(1, "CA", "A", 0.90, 1.0),
            atom_line(2, "CA", " ", 0.10, 2.0),
        ]
        selected, _, removed = docking._select_chain_atom_records(lines, "A")
        self.assertEqual(len(selected), 1)
        self.assertEqual(float(selected[0][30:38]), 2.0)
        self.assertEqual(removed, 1)

    def test_fpocket_invocation_uses_isolated_working_directory(self):
        root = Path("/tmp/markos-fpocket-test")
        pdb = root / "target.pdb"
        command, options = docking._fpocket_invocation("/usr/bin/fpocket", pdb, root)
        self.assertEqual(command, ["/usr/bin/fpocket", "-f", str(pdb)])
        self.assertEqual(options["cwd"], str(root))
        self.assertEqual(options["timeout"], 120)
        self.assertFalse(options["check"])

    def test_fpocket_output_discovery_supports_nested_directory(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            pocket_dir = root / "target_out" / "pockets"
            pocket_dir.mkdir(parents=True)
            expected = pocket_dir / "pocket1_atm.pdb"
            expected.write_text("ATOM test\n", encoding="utf-8")
            self.assertEqual(docking._fpocket_pocket_files(root), [expected])


if __name__ == "__main__":
    unittest.main()
