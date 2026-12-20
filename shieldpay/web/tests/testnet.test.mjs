import assert from "node:assert/strict";
import test from "node:test";
import { address, prepare, spendable } from "../wallet/transparent.ts";

const key = "1".padStart(64,"0");
const target = address("2".padStart(64,"0"));
const coin = {hash:"11".repeat(32), index:0, value:100000, height:4765550,
  script:"76a914751e76e8199196d454941c45d1b3a323f1433bd688ac"};
const snapshot = {height:4765562,branch:"42e13092",coins:[coin]};

test("transparent v5 transfer, change and fee",()=>{
  const tx = prepare(key,snapshot,target,"0.0005");
  assert.equal(tx.id,"8e413ea8c3e25ebb6724e71fe4b24cd68bd0b3fef161e519b1fe0bd535d20b45");
  assert.equal(tx.fee,10000);
  assert.equal(tx.amount,50000);
  assert.equal(tx.raw.slice(0,24),"050000800a27a7269230e142");
  assert.equal(prepare(key,snapshot,target,"0.0009").fee,10000);
});

test("reject unsafe outputs, amounts and unsupported networks",()=>{
  for(const text of ["-1","0","NaN","1e-5","0.00090001","0.000100001"])
    assert.throws(()=>prepare(key,snapshot,target,text));
  assert.throws(()=>prepare(key,snapshot,"t1"+target.slice(2),"0.0001"));
  assert.throws(()=>prepare(key,{...snapshot,branch:"00000000"},target,"0.0001"));
  assert.throws(()=>spendable({...snapshot,coins:[coin,coin]},address(key)));
  assert.throws(()=>spendable({...snapshot,coins:[{...coin,script:"00"}]},address(key)));
});
