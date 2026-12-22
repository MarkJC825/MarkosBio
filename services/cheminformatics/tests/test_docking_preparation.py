import unittest
from unittest.mock import patch
from pathlib import Path
from types import SimpleNamespace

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

    def test_fpocket_runs_in_isolated_directory_and_discovers_nested_output(self):
        atoms = [atom_line(i + 1, "CA", x=float(i), residue_number=i + 1) for i in range(35)]
        payload = docking.ReceptorPreparationRequest(pdb_id="1ABC", pdb_text="\n".join(atoms), chain="A")
        def fake_run(command, **kwargs):
            root = Path(kwargs["cwd"])
            pocket_dir = root / "target_out" / "pockets"
            pocket_dir.mkdir(parents=True)
            coords = [
                "ATOM      1  C   ALA A   1       1.000   2.000   3.000  1.00 20.00           C",
                "ATOM      2  C   ALA A   1       2.000   3.000   4.000  1.00 20.00           C",
                "ATOM      3  C   ALA A   1       3.000   4.000   5.000  1.00 20.00           C",
                "ATOM      4  C   ALA A   1       4.000   5.000   6.000  1.00 20.00           C",
            ]
            (pocket_dir / "pocket1_atm.pdb").write_text("\n".join(coords))
            return SimpleNamespace(returncode=0, stdout="", stderr="")
        router = docking.create_docking_router(lambda: None)
        endpoint = next(route.endpoint for route in router.routes if route.path == "/v1/detect-pockets")
        with patch.object(docking.shutil, "which", return_value="/usr/bin/fpocket"), patch.object(docking.subprocess, "run", side_effect=fake_run) as run:
            result = endpoint(payload, None)
        self.assertEqual(result["status"], "detected")
        self.assertEqual(result["pockets"][0]["atom_count"], 4)
        self.assertTrue(run.call_args.kwargs["cwd"])


if __name__ == "__main__":
    unittest.main()
