import { readdirSync, readFileSync, writeFileSync } from "node:fs";

// Last-line deduper: keep each distinct line once, at its last occurrence,
// in the order of those last occurrences. Byte-exact.
//
// One backward pass over the raw bytes. Walking from the end, the first
// time a line is met is its last occurrence, so kept lines are exactly
// the lines not seen yet in this walk. They are compacted in place into
// the tail of the input buffer (the output is a subsequence of the input
// lines, so the write cursor never reaches bytes still to be scanned,
// and copies already placed are never overwritten again).
//
// Seen lines live in an open-addressing table keyed by an FNV-1a hash of
// the line (accumulated during the backward walk, so bytes are touched
// once) mixed with the line length. A hash hit is always verified by
// comparing every byte, so hash collisions only cost time. Lines of one
// or two bytes bypass the table: direct seen-flags indexed by their
// bytes. The table stores the offset of the kept copy in the compacted
// tail, which stays valid for later comparisons.

const inDir = process.env.MAKEFUN_INPUT_DIR || "/input";
const name = readdirSync(inDir)[0];
const b = readFileSync(inDir + "/" + name);
const n = b.length;
const u = new Uint8Array(b.buffer, b.byteOffset, n);

let cap = 1024;
while (cap < n / 6) cap <<= 1;
let mask = cap - 1;
let limit = (cap * 7) / 10;
let count = 0;
let tab = new Int32Array(cap * 2); // interleaved: hash, keptOffset + 1
const seen1 = new Uint8Array(256);
const seen2 = new Uint8Array(65536);

let dest = n;
let end = n - 1; // index of the LF ending the current line
let h = 2166136261 | 0;

for (let i = n - 2; i >= -1; i--) {
  const c = i >= 0 ? u[i] : 10;
  if (c !== 10) {
    h = Math.imul(h ^ c, 16777619);
    continue;
  }
  const start = i + 1;
  const len = end - start;
  let dup = false;
  let slot = -1;
  if (len === 2) {
    const k = u[start] | (u[start + 1] << 8);
    if (seen2[k]) dup = true;
    else seen2[k] = 1;
  } else if (len === 1) {
    const k = u[start];
    if (seen1[k]) dup = true;
    else seen1[k] = 1;
  } else {
    const hh = (h ^ Math.imul(len, 0x9e3779b1)) | 0;
    slot = (hh & mask) * 2;
    for (;;) {
      const o = tab[slot + 1];
      if (o === 0) {
        if (count >= limit) {
          // Grow and rehash, then probe again for this line.
          const old = tab;
          cap <<= 1;
          mask = cap - 1;
          limit = (cap * 7) / 10;
          tab = new Int32Array(cap * 2);
          for (let s = 0; s < old.length; s += 2) {
            const oo = old[s + 1];
            if (oo !== 0) {
              let t = (old[s] & mask) * 2;
              while (tab[t + 1] !== 0) t = (t + 2) & (mask * 2 + 1);
              tab[t] = old[s];
              tab[t + 1] = oo;
            }
          }
          slot = (hh & mask) * 2;
          continue;
        }
        tab[slot] = hh;
        count++;
        break;
      }
      if (tab[slot] === hh) {
        const os = o - 1;
        // Same length iff the kept copy's byte at len is its LF.
        let eq = u[os + len] === 10;
        if (eq) {
          for (let j = len - 1; j >= 0; j--) {
            if (u[os + j] !== u[start + j]) {
              eq = false;
              break;
            }
          }
        }
        if (eq) {
          dup = true;
          break;
        }
      }
      slot = (slot + 2) & (mask * 2 + 1);
    }
  }
  if (!dup) {
    dest -= len + 1;
    if (slot >= 0) tab[slot + 1] = dest + 1;
    if (dest !== start) {
      for (let j = len; j >= 0; j--) u[dest + j] = u[start + j];
    }
  }
  end = i;
  h = 2166136261 | 0;
}

writeFileSync((process.env.MAKEFUN_OUTPUT_DIR || "/output") + "/" + name.slice(0, -3) + ".out", b.subarray(dest));
