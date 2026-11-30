// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Read a GGUF model file's header: the metadata a runner needs to plan memory
// (architecture, layers, attention shape, trained context) and whether its
// chat template knows tools, and — from the tensors' table — how many bytes
// a mixture of experts keeps in its experts, layer by layer. Reads from the
// start of the file only; large arrays (the tokenizer's vocabulary) are
// skipped, never held.

import fs from 'node:fs'

const T = { U8: 0, I8: 1, U16: 2, I16: 3, U32: 4, I32: 5, F32: 6, BOOL: 7, STRING: 8, ARRAY: 9, U64: 10, I64: 11, F64: 12 }
const SIZE = { 0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 7: 1, 10: 8, 11: 8, 12: 8 }

class Reader {
  constructor(fd) {
    this.fd = fd
    this.buf = Buffer.alloc(0)
    this.pos = 0 // position of buf[0] in the file
    this.off = 0 // read offset within buf
  }
  need(n) {
    if (this.off + n <= this.buf.length) return
    const keep = this.buf.subarray(this.off)
    const chunk = Buffer.alloc(Math.max(n, 1 << 20))
    const got = fs.readSync(this.fd, chunk, 0, chunk.length, this.pos + this.buf.length)
    if (keep.length + got < n) throw new Error('Unexpected end of GGUF header')
    this.pos += this.off
    this.buf = Buffer.concat([keep, chunk.subarray(0, got)])
    this.off = 0
  }
  skip(n) {
    // Large skips move the window without reading what lies between.
    const inBuf = this.buf.length - this.off
    if (n <= inBuf) {
      this.off += n
      return
    }
    this.pos += this.buf.length + (n - inBuf)
    this.buf = Buffer.alloc(0)
    this.off = 0
  }
  u32() { this.need(4); const v = this.buf.readUInt32LE(this.off); this.off += 4; return v }
  u64() { this.need(8); const v = this.buf.readBigUInt64LE(this.off); this.off += 8; return Number(v) }
  str() {
    const n = this.u64()
    if (n > 64 * 1024 * 1024) throw new Error('GGUF string too long')
    this.need(n)
    const s = this.buf.toString('utf8', this.off, this.off + n)
    this.off += n
    return s
  }
  scalar(t) {
    this.need(SIZE[t] ?? 8)
    const b = this.buf, o = this.off
    let v
    switch (t) {
      case T.U8: v = b.readUInt8(o); break
      case T.I8: v = b.readInt8(o); break
      case T.U16: v = b.readUInt16LE(o); break
      case T.I16: v = b.readInt16LE(o); break
      case T.U32: v = b.readUInt32LE(o); break
      case T.I32: v = b.readInt32LE(o); break
      case T.F32: v = b.readFloatLE(o); break
      case T.BOOL: v = b.readUInt8(o) !== 0; break
      case T.U64: v = Number(b.readBigUInt64LE(o)); break
      case T.I64: v = Number(b.readBigInt64LE(o)); break
      case T.F64: v = b.readDoubleLE(o); break
      default: throw new Error(`GGUF type ${t}`)
    }
    this.off += SIZE[t]
    return v
  }
}

/** The header's key/values, arrays reduced to { length, first } (small numeric arrays kept). */
export function readGgufMeta(file) {
  const fd = fs.openSync(file, 'r')
  try {
    const r = new Reader(fd)
    r.need(4)
    if (r.buf.toString('latin1', 0, 4) !== 'GGUF') throw new Error('Not a GGUF file')
    r.off = 4
    const version = r.u32()
    if (version < 2) throw new Error(`GGUF version ${version} is too old`)
    const tensorCount = r.u64()
    const kvCount = r.u64()
    const meta = {}
    for (let i = 0; i < kvCount; i++) {
      const key = r.str()
      const t = r.u32()
      if (t === T.STRING) meta[key] = r.str()
      else if (t === T.ARRAY) {
        const et = r.u32()
        const n = r.u64()
        if (et === T.STRING) {
          for (let j = 0; j < n; j++) r.skip(r.u64())
          meta[key] = { length: n }
        } else if (SIZE[et]) {
          if (n <= 256) meta[key] = Array.from({ length: n }, () => r.scalar(et))
          else {
            r.skip(n * SIZE[et])
            meta[key] = { length: n }
          }
        } else throw new Error(`GGUF nested array in ${key}`)
      } else meta[key] = r.scalar(t)
    }
    return { version, meta, tensors: expertsOf(r, tensorCount, Number(meta['general.alignment']) || 32, fs.fstatSync(fd).size) }
  } finally {
    fs.closeSync(fd)
  }
}

const MAX_TENSORS = 200_000

/** An expert's weights: blk.<n>.ffn_{gate,up,down,gate_up}_exps.* (shared experts, _shexp, are not). */
const EXPERT_TENSOR = /^blk\.(\d+)\.ffn_(?:gate|up|down|gate_up)_exps\./

/**
 * The tensors' table, read after the metadata: each tensor's size is the gap
 * to the next one's offset (the last's, to the file's end). Returns the bytes
 * in experts' weights and the layers that hold them; { expertBytes: 0 } for a
 * dense model, null when the table cannot be read.
 */
function expertsOf(r, count, alignment, fileSize) {
  // A count from the file, as block_count is (AUDIT-2026-11-30 S8): the largest models hold a few thousand tensors.
  if (count > MAX_TENSORS) return null
  try {
    const list = []
    for (let i = 0; i < count; i++) {
      const name = r.str()
      const dims = r.u32()
      r.skip(8 * dims)
      r.u32() // type
      list.push({ name, offset: r.u64() })
    }
    const at = r.pos + r.off
    const dataStart = Math.ceil(at / alignment) * alignment
    list.sort((a, b) => a.offset - b.offset)
    let expertBytes = 0
    const layers = new Set()
    for (let i = 0; i < list.length; i++) {
      const end = i + 1 < list.length ? list[i + 1].offset : fileSize - dataStart
      const m = list[i].name.match(EXPERT_TENSOR)
      if (!m) continue
      expertBytes += Math.max(0, end - list[i].offset)
      layers.add(m[1])
    }
    return { expertBytes, expertLayers: layers.size }
  } catch {
    return null
  }
}

/** The most layers a model is taken to have: the largest today have under 200. */
export const MAX_LAYERS = 4096

/**
 * What planning needs, from the metadata. kvKB: f16 KV cache per token of
 * context, from the layers that attend to the whole context; swaBytes: the
 * fixed cache of sliding-window layers, which keep only their window
 * (Gemma, gpt-oss). Per layer where the file gives per-layer values.
 */
export function modelFacts(meta, tensors = null) {
  const arch = meta['general.architecture'] ?? 'unknown'
  const g = (k) => meta[`${arch}.${k}`]
  // A count the file gives: the loop below runs that many times on the service's own thread. 1 to 4,096 layers, or not
  // known (AUDIT-2026-11-30 S8: a 152-byte file saying 400 million held the app for 104 s, each time the list opened).
  const blocks = Number(g('block_count'))
  const layers = Number.isInteger(blocks) && blocks >= 1 && blocks <= MAX_LAYERS ? blocks : null
  const perLayer = (v, i) => (Array.isArray(v) ? Number(v[i]) : Number(v))
  const headsRaw = g('attention.head_count')
  const kvRaw = g('attention.head_count_kv') ?? headsRaw
  const embed = Number(g('embedding_length')) || null
  const window = Number(g('attention.sliding_window')) || 0
  const pattern = g('attention.sliding_window_pattern')
  let kvBytes = 0
  let swaBytes = 0
  if (layers && kvRaw != null) {
    for (let i = 0; i < layers; i++) {
      const kvHeads = perLayer(kvRaw, i)
      const heads = perLayer(headsRaw, i)
      // With a pattern, true = sliding; without one but with a window, every other layer slides (gpt-oss).
      const sliding = window > 0 && (Array.isArray(pattern) ? Boolean(pattern[i]) : i % 2 === 0)
      const k = Number(sliding ? g('attention.key_length_swa') ?? g('attention.key_length') : g('attention.key_length')) || (embed && heads ? embed / heads : 0)
      const v = Number(sliding ? g('attention.value_length_swa') ?? g('attention.value_length') : g('attention.value_length')) || k
      const perToken = kvHeads * (k + v) * 2
      if (sliding) swaBytes += perToken * window
      else kvBytes += perToken
    }
  }
  const kvKB = kvBytes ? Math.round(kvBytes / 1024) : null
  const template = typeof meta['tokenizer.chat_template'] === 'string' ? meta['tokenizer.chat_template'] : ''
  // A mixture of experts reads only the experts a token is routed to: about
  // used/count of the expert weights, which are most of the model, plus the
  // shared rest (attention, embeddings), taken as a tenth.
  const experts = Number(g('expert_count')) || 0
  const used = Number(g('expert_used_count')) || 0
  const activeShare = experts > 1 && used > 0 ? Math.min(1, 0.1 + (0.9 * used) / experts) : 1
  return {
    arch,
    name: meta['general.name'] ?? null,
    sizeLabel: meta['general.size_label'] ?? null,
    contextLength: Number(g('context_length')) || null,
    layers,
    kvKB,
    swaBytes,
    tools: template ? /tool/i.test(template) : null,
    experts: experts || null,
    expertsUsed: used || null,
    // Bytes in the experts' weights and the layers holding them (from the tensors' table): what --n-cpu-moe moves to RAM.
    expertBytes: tensors?.expertBytes || null,
    expertLayers: tensors?.expertLayers || null,
    activeShare,
  }
}
