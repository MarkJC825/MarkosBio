import test from "node:test";
import assert from "node:assert/strict";
import { parseCifLoops, expandOperatorExpression, readMmcifAssemblies } from "./mmcif-assembly.ts";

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
