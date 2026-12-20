import { secp256k1 } from "@noble/curves/secp256k1.js";
import { blake2b } from "@noble/hashes/blake2.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { ripemd160 } from "@noble/hashes/legacy.js";
import { bytesToHex, concatBytes as join, hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import { base58check } from "@scure/base";

type Coin = {hash:string; index:number; script:string; value:number; height:number};
export type Snapshot = {height:number; branch:string; coins:Coin[]};
export type Draft = {id:string; raw:string; amount:number; fee:number; target:string};

const codec = base58check(sha256);
const prefix = Uint8Array.of(0x1d, 0x25);
const seq = hexToBytes("ffffffff");
const all = Uint8Array.of(1);

export function createKey() { return bytesToHex(secp256k1.utils.randomSecretKey()); }

export function address(key:string) {
  const pub = secp256k1.getPublicKey(hexToBytes(key));
  return codec.encode(join(prefix, ripemd160(sha256(pub))));
}

function script(addr:string) {
  if (!/^tm[1-9A-HJ-NP-Za-km-z]{33}$/.test(addr)) throw Error("Expected tm… Testnet address");
  const decoded = codec.decode(addr);
  if (decoded.length !== 22 || decoded[0] !== prefix[0] || decoded[1] !== prefix[1])
    throw Error("Wrong Testnet prefix");
  return join(hexToBytes("76a914"), decoded.slice(2), hexToBytes("88ac"));
}

function uint(n:number, size=4) {
  if (!Number.isSafeInteger(n) || n < 0 || n >= 2 ** (8*size)) throw Error("Integer out of range");
  const buf = new Uint8Array(size);
  if (size === 8) new DataView(buf.buffer).setBigUint64(0, BigInt(n), true);
  else new DataView(buf.buffer).setUint32(0, n, true);
  return buf;
}

// CompactSize for this wallet's short scripts and limited input/output counts.
function count(n:number) {
  if (n >= 253) throw Error("Transaction too large");
  return Uint8Array.of(n);
}

function field(bytes:Uint8Array) { return join(count(bytes.length), bytes); }

function digest(tag:string,...parts:Uint8Array[]) {
  return blake2b(join(...parts), {dkLen:32, personalization:utf8ToBytes(tag)});
}

export function spendable(snapshot:Snapshot, source:string) {
  const expected = bytesToHex(script(source));
  const seen = new Set<string>();
  return snapshot.coins.filter(c => {
    const id = c.hash + ":" + c.index;
    if (seen.has(id) || !/^[0-9a-f]{64}$/.test(c.hash) || c.script !== expected ||
        !Number.isSafeInteger(c.value) || c.value <= 0 || !Number.isInteger(c.index) || c.index < 0)
      throw Error("Invalid Testnet output");
    seen.add(id);
    return c.height > 0 && c.height <= snapshot.height;
  });
}

export function prepare(key:string, snapshot:Snapshot, target:string, text:string):Draft {
  const source = address(key);
  const destination = script(target);
  if (target === source) throw Error("Choose a different recipient");
  if (!/^\d{1,8}(\.\d{1,8})?$/.test(text)) throw Error("Invalid TAZ amount");
  const [whole, fraction = ""] = text.split(".");
  const amount = Number(whole + fraction.padEnd(8, "0"));
  if (!Number.isSafeInteger(amount) || amount < 1000) throw Error("Minimum 0.00001 TAZ");
  if (snapshot.branch !== "42e13092") throw Error("Unsupported Testnet upgrade");
  const available = spendable(snapshot, source).sort((a,b) => b.value - a.value);
  const inputs:Coin[] = [];
  let total = 0, fee = 0;
  for (const c of available.slice(0,50)) {
    inputs.push(c);
    total += c.value;
    fee = 5000 * Math.max(2,inputs.length);
    if (total >= amount + fee) break;
  }
  if (!Number.isSafeInteger(total) || total < amount + fee) throw Error("Insufficient confirmed TAZ including fee");
  const own = field(script(source));
  const outputs = [join(uint(amount,8), field(destination))];
  const change = total - amount - fee;
  if (change >= 1000) outputs.push(join(uint(change,8), own));
  else fee += change;

  // ZIP 225 v5, transparent P2PKH only. Lightwalletd returns wire-order hashes.
  const branch = hexToBytes(snapshot.branch).reverse();
  const header = join(hexToBytes("050000800a27a726"),branch,uint(0),uint(snapshot.height+40));
  const refs = inputs.map(c=>join(hexToBytes(c.hash),uint(c.index)));
  const values = inputs.map(c=>uint(c.value,8));
  // ZIP 244 T.1–T.4 and S.2, SIGHASH_ALL commits to every input amount and script.
  const prevouts = digest("ZTxIdPrevoutHash",...refs);
  const sequences = digest("ZTxIdSequencHash",...inputs.map(()=>seq));
  const amounts = digest("ZTxTrAmountsHash",...values);
  const scripts = digest("ZTxTrScriptsHash",...inputs.map(()=>own));
  const out = digest("ZTxIdOutputsHash",...outputs);
  const root = (transparent:Uint8Array) => blake2b(join(digest("ZTxIdHeadersHash",header),
    transparent,digest("ZTxIdSaplingHash"),digest("ZTxIdOrchardHash")),
    {dkLen:32, personalization:join(utf8ToBytes("ZcashTxHash_"),branch)});
  const id = bytesToHex(root(digest("ZTxIdTranspaHash",prevouts,sequences,out)).reverse());
  const secret = hexToBytes(key);
  const pub = secp256k1.getPublicKey(secret);
  const signed = refs.map((ref,i)=>{
    const input = digest("Zcash___TxInHash",ref,values[i],own,seq);
    const hash = root(digest("ZTxIdTranspaHash",all,prevouts,amounts,scripts,sequences,out,input));
    const signature = secp256k1.sign(hash,secret,{prehash:false,format:"der",lowS:true});
    return join(ref,field(join(field(join(signature,all)),field(pub))),seq);
  });
  const raw = bytesToHex(join(header,count(inputs.length),...signed,count(outputs.length),...outputs,new Uint8Array(3)));
  return {id,raw,amount,fee,target};
}
