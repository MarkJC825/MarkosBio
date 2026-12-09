import test from "node:test";
import assert from "node:assert/strict";
import {parse96WellMatrix} from "./assay-matrix.mjs";
const wells=Array.from({length:96},(_,i)=>({well:String.fromCharCode(65+Math.floor(i/12))+(i%12+1),sampleId:"S"+i,role:"test_sample",concentration:i+1,unit:"µM",replicate:1}));
const matrix=Array.from({length:8},(_,r)=>Array.from({length:12},(_,c)=>String(r*12+c+1)).join("\\t")).join("\\n");
test("maps a complete tab-separated 8 by 12 matrix to saved well assignments",()=>{const rows=parse96WellMatrix(matrix,wells);assert.equal(rows.length,96);assert.equal(rows[0].well,"A1");assert.equal(rows[11].well,"A12");assert.equal(rows[12].well,"B1");assert.equal(rows[95].well,"H12");assert.equal(rows[95].assignment.sampleId,"S95");});
test("accepts row-labelled comma-separated matrices and blank cells",()=>{const text=Array.from({length:8},(_,r)=>[String.fromCharCode(65+r),...Array.from({length:12},(_,c)=>r===0&&c===0?"":String(r*12+c+1))].join(",")).join("\\n");const rows=parse96WellMatrix(text,wells);assert.equal(rows.length,95);assert.equal(rows.some(x=>x.well==="A1"),false);});
test("rejects wrong dimensions and non-numeric values",()=>{assert.throws(()=>parse96WellMatrix("1,2\\n3,4",wells),/exactly eight/);const bad=matrix.replace("1\\t2","one\\t2");assert.throws(()=>parse96WellMatrix(bad,wells),/A1.*numeric/);});
test("refuses measurements without a saved well assignment",()=>{assert.throws(()=>parse96WellMatrix(matrix,wells.slice(1)),/A1.*no saved well assignment/);});
