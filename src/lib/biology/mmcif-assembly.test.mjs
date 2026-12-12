import test from "node:test";
import assert from "node:assert/strict";
import { parseCifLoops, expandOperatorExpression, readMmcifAssemblies, auditMmcifAssemblyGeometry, auditMmcifLigandChemistry } from "./mmcif-assembly.ts";

const cif = `data_demo
loop_
_pdbx_struct_oper_list.id
_pdbx_struct_oper_list.matrix[1][1]
_pdbx_struct_oper_list.matrix[1][2]
_pdbx_struct_oper_list.matrix[1][3]
_pdbx_struct_oper_list.matrix[2][1]
_pdbx_struct_oper_list.matrix[2][2]
_pdbx_struct_oper_list.matrix[2][3]
_pdbx_struct_oper_list.matrix[3][1]
_pdbx_struct_oper_list.matrix[3][2]
_pdbx_struct_oper_list.matrix[3][3]
_pdbx_struct_oper_list.vector[1]
_pdbx_struct_oper_list.vector[2]
_pdbx_struct_oper_list.vector[3]
1 1 0 0 0 1 0 0 0 1 0 0 0
2 1 0 0 0 1 0 0 0 1 10 0 0
#
loop_
_pdbx_struct_assembly_gen.assembly_id
_pdbx_struct_assembly_gen.oper_expression
_pdbx_struct_assembly_gen.asym_id_list
1 (1,2) A,B
#
`;

test("reads mmCIF assembly operators and assembly-generation rows", () => {
  const result = readMmcifAssemblies(cif);
  assert.equal(result.operators.length, 2);
  assert.equal(result.generations[0].assemblyId, "1");
  assert.deepEqual(result.generations[0].asymIds, ["A", "B"]);
  assert.equal(result.operators[1].vector[0], 10);
});

test("expands operator products and numeric ranges deterministically", () => {
  assert.deepEqual(expandOperatorExpression("(1-2)(3,4)"), [["1","3"],["1","4"],["2","3"],["2","4"]]);
});

test("rejects malformed loops and excessive operator expansion", () => {
  assert.throws(() => parseCifLoops("data_x loop_ _a.x _a.y 1"));
  assert.throws(() => expandOperatorExpression("(1-100)(1-100)"), /safety limit/);
});

test("audits selected mmCIF assembly geometry from atom_site coordinates", () => {
 const structure = cif + `loop_
_atom_site.label_comp_id
_atom_site.label_atom_id
_atom_site.type_symbol
_atom_site.label_asym_id
_atom_site.Cartn_x
_atom_site.Cartn_y
_atom_site.Cartn_z
LIG C1 C A 0 0 0
LIG C2 C A 1.4 0 0
LIG C1 C B 10 0 0
LIG C2 C B 11.4 0 0
#`;
 const result=auditMmcifAssemblyGeometry(structure,"1");
 assert.equal(result.status,"audited");
 assert.equal(result.generatedChainInstanceCount,4);
 assert.ok(result.minimumInterInstanceHeavyAtomDistanceAngstrom!==null);
});

test("reconciles ligand coordinate atoms with chemical component atom and bond dictionaries", () => {
 const structure = cif + `loop_
_atom_site.label_comp_id
_atom_site.label_atom_id
_atom_site.type_symbol
_atom_site.label_asym_id
_atom_site.Cartn_x
_atom_site.Cartn_y
_atom_site.Cartn_z
LIG C1 C A 0 0 0
LIG O1 O A 1.2 0 0
#
loop_
_chem_comp.id
_chem_comp.formula
_chem_comp.pdbx_formal_charge
LIG C O 0
#
loop_
_chem_comp_atom.comp_id
_chem_comp_atom.atom_id
_chem_comp_atom.type_symbol
LIG C1 C
LIG O1 O
#
loop_
_chem_comp_bond.comp_id
_chem_comp_bond.atom_id_1
_chem_comp_bond.atom_id_2
_chem_comp_bond.value_order
LIG C1 O1 DOUB
#`;
 const result=auditMmcifLigandChemistry(structure);
 assert.equal(result.length,1);
 assert.equal(result[0].status,"chemistry_consistent_with_dictionary");
 assert.equal(result[0].dictionaryBondCount,1);
 assert.deepEqual(result[0].bondOrders,["DOUB"]);
});
