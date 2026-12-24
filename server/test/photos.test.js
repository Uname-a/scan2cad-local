// SPDX-License-Identifier: AGPL-3.0-only
// Reference photos for the AI model (ROADMAP.md A10): what a file is told by its bytes, place, time and camera taken
// out before it is kept, the limits; what is really sent, against a scripted OpenAI-compatible server (the photos there,
// made smaller, kept when older pictures are let go and through a hand-over, not sent to a model that cannot see); the
// service's routes; who is told what in the page; the inbox and the command line. No browser: a page is played.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-photos-'))
process.env.SCANLOCAL_DATA_DIR = tmp
process.env.SCANLOCAL_PORT = '0'
const P = await import('../src/photos.js')
const { PhotoPage, photosToSend, sentPhoto, usePhotoPage } = await import('../src/photopage.js')
const { agentTools, runAgent } = await import('../src/agent.js')
const { createLlm } = await import('../src/llm.js')
const { agentSession, runExternalAgent } = await import('../src/external.js')
const { brokenBrief } = await import('../src/broken.js')
const { photosCost } = await import('../src/cost.js')
const { photosBeside, showsByName } = await import('../src/inbox.js')
const { photoKind, photoWords, withScan } = await import('../public/photos.js')
const { photosGoTo } = await import('../public/whichmodel.js')
after(() => fs.rmSync(tmp, { recursive: true, force: true }))

const seg = (marker, body) => {
  const head = Buffer.from([0xff, marker, 0, 0])
  head.writeUInt16BE(body.length + 2, 2)
  return Buffer.concat([head, body])
}
/** An Exif block with an orientation, a camera and a place: what a telephone writes. */
function exif(orientation) {
  const t = Buffer.alloc(200)
  t.write('MM', 0, 'latin1')
  t.writeUInt16BE(42, 2)
  t.writeUInt32BE(8, 4)
  t.writeUInt16BE(2, 8)
  t.writeUInt16BE(0x010f, 10) // the maker
  t.writeUInt16BE(2, 12)
  t.writeUInt32BE(12, 14)
  t.writeUInt32BE(100, 18)
  t.writeUInt16BE(0x0112, 22)
  t.writeUInt16BE(3, 24)
  t.writeUInt32BE(1, 26)
  t.writeUInt16BE(orientation, 30)
  t.write('SECRETCAMERA', 100, 'latin1')
  t.write('GPS59.3293N', 130, 'latin1')
  return Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), t])
}
/** A JPEG's bytes w × h with everything a camera puts beside its picture. Its picture is no real one. */
function jpeg(w = 1600, h = 1200, { orientation = 6, tail = 'MOVINGPICTURE' } = {}) {
  const sof = Buffer.from([8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 0x11, 0])
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    seg(0xe0, Buffer.concat([Buffer.from('JFIF\0', 'latin1'), Buffer.from([1, 1, 0, 0, 1, 0, 1, 1, 1]), Buffer.from('THM')])),
    seg(0xe1, exif(orientation)),
    seg(0xe1, Buffer.from('http://ns.adobe.com/xap/1.0/\0<x>XMPPLACE</x>')),
    seg(0xe2, Buffer.from('ICC_PROFILE\0OWNERNAME')),
    seg(0xfe, Buffer.from('COMMENTWORDS')),
    seg(0xdb, Buffer.alloc(65, 1)),
    seg(0xc0, sof),
    seg(0xda, Buffer.from([1, 1, 0, 0, 63, 0])),
    Buffer.from([1, 2, 0xff, 0, 3, 0xff, 0xd0, 4, 5]),
    Buffer.from([0xff, 0xd9]),
    Buffer.from(tail),
  ])
}
const crc = (b) => {
  let c = 0xffffffff
  for (const x of b) {
    c ^= x
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  }
  return (c ^ 0xffffffff) >>> 0
}
const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
  const out = Buffer.alloc(body.length + 8)
  out.writeUInt32BE(data.length, 0)
  body.copy(out, 4)
  out.writeUInt32BE(crc(body), body.length + 4)
  return out
}
/** A real PNG, grey, w × h, with words and a time in it. */
function png(w = 64, h = 48) {
  const head = Buffer.alloc(13)
  head.writeUInt32BE(w, 0)
  head.writeUInt32BE(h, 4)
  head[8] = 8
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('tEXt', Buffer.from('Author\0OWNERNAME')), chunk('tIME', Buffer.alloc(7, 1)), chunk('IDAT', zlib.deflateSync(Buffer.alloc((w + 1) * h, 90))), chunk('IEND', Buffer.alloc(0))])
}
function webp(w = 200, h = 100, { exifToo = true, anim = false } = {}) {
  const c = (type, d) => {
    const head = Buffer.alloc(8)
    head.write(type, 0, 'latin1')
    head.writeUInt32LE(d.length, 4)
    return Buffer.concat([head, d, Buffer.alloc(d.length % 2)])
  }
  const x = Buffer.alloc(10)
  x[0] = 0x0c | (anim ? 2 : 0)
  x.writeUIntLE(w - 1, 4, 3)
  x.writeUIntLE(h - 1, 7, 3)
  const vp8 = Buffer.alloc(20)
  vp8.writeUInt16LE(w, 6)
  vp8.writeUInt16LE(h, 8)
  const body = Buffer.concat([c('VP8X', x), ...(anim ? [c('ANIM', Buffer.alloc(6))] : []), c('VP8 ', vp8), ...(exifToo ? [c('EXIF', exif(8)), c('XMP ', Buffer.from('XMPPLACE'))] : [])])
  const head = Buffer.alloc(12)
  head.write('RIFF', 0, 'latin1')
  head.writeUInt32LE(body.length + 4, 4)
  head.write('WEBP', 8, 'latin1')
  return Buffer.concat([head, body])
}
const heic = () => Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic'), Buffer.alloc(40)])
const SECRETS = ['SECRETCAMERA', 'GPS59', 'XMPPLACE', 'OWNERNAME', 'COMMENTWORDS', 'MOVINGPICTURE', 'THM', 'Author']

test('a photo is told by its bytes and kept with nothing but its picture: no place, time, camera, words or second picture', () => {
  for (const [b, kind, size] of [[jpeg(), 'jpeg', [1200, 1600]], [png(), 'png', [64, 48]], [webp(), 'webp', [100, 200]]]) {
    assert.equal(P.photoKind(b), kind)
    const p = P.cleanPhoto(b)
    assert.deepEqual([p.width, p.height], size, `${kind}: its size as it is seen, the right way up`)
    for (const s of SECRETS) assert.ok(!p.data.includes(s), `${kind} still holds ${s}`)
    // What was cleaned is a photo still, and cleaning it again changes nothing: the way up is kept.
    const again = P.cleanPhoto(p.data)
    assert.deepEqual([again.width, again.height, again.orientation], [p.width, p.height, p.orientation])
    assert.ok(again.data.equals(p.data))
  }
  assert.equal(P.cleanPhoto(jpeg()).orientation, 6)
  // Its picture's own data is as it was: the scan with its stuffed byte and restart mark.
  assert.ok(P.cleanPhoto(jpeg()).data.includes(Buffer.from([1, 2, 0xff, 0, 3, 0xff, 0xd0, 4, 5, 0xff, 0xd9])))
})

test('what is no photo is refused in words with the way round: HEIC, a moving picture, another file, one cut short, too large, too many pixels', () => {
  const no = (b, re, status) => assert.throws(() => P.cleanPhoto(b), (e) => re.test(e.message) && (!status || e.status === status), re)
  no(heic(), /HEIC.*Save it as JPEG/, 415)
  no(webp(200, 100, { anim: true }), /moving picture/)
  no(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="x()"></svg>'), /not a photo the app reads/, 415)
  no(Buffer.from('GIF89a'.padEnd(40, 'x')), /not a photo/, 415)
  no(Buffer.alloc(0), /empty/)
  no(jpeg().subarray(0, 200), /damaged or cut short/)
  no(png().subarray(0, 60), /damaged or cut short/)
  no(webp().subarray(0, 40), /damaged or cut short/)
  no(jpeg(9000, 9000), /9000 × 9000 pixels/, 413)
  no(jpeg(16, 16), /too small/)
  no(Buffer.concat([jpeg(), Buffer.alloc(P.MAX_PHOTO_BYTES)]), /over 25 MB/, 413)
  // Any bytes at all are answered with a refusal, never another error.
  for (let n = 0; n < 300; n++) {
    const b = Buffer.from([jpeg(), png(), webp()][n % 3])
    for (let k = 0; k < 6; k++) b[12 + ((n * 7919 + k * 104729) % (b.length - 12))] = (n * 31 + k * 17) & 255
    try {
      P.cleanPhoto(b)
    } catch (e) {
      assert.equal(e.code, 'photo', `${n}: ${e.stack}`)
    }
  }
})

const jobDir = () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'job-'))
  fs.mkdirSync(path.join(dir, 'input'))
  return dir
}
/** A page that makes photos smaller, played: what it was asked, and a picture that says so. */
function playedPage() {
  const asked = []
  usePhotoPage({
    read: async (file, { max, box }) => {
      asked.push({ file: path.basename(file), max, box })
      return { mime: 'image/jpeg', data: Buffer.from(`SMALL ${asked.length}`).toString('base64'), width: max, height: max / 2 }
    },
  })
  return asked
}

test('photos kept with a part: eight for a run, their names not kept, a change’s own apart, copied to a run made again', () => {
  const dir = jobDir()
  let have = []
  for (let i = 0; i < P.MAX_PHOTOS; i++) have = [...have, P.keepPhoto(dir, jpeg(), { shows: i ? 'side' : 'before', note: 'the lug\nhere' }, have)]
  assert.equal(have[0].note, 'the lug here')
  assert.throws(() => P.keepPhoto(dir, jpeg(), {}, have), /8 photos at most/)
  const own = P.keepPhoto(dir, png(), { shows: 'nonsense', change: true }, have)
  assert.equal(own.shows, 'now')
  assert.deepEqual(P.photosFor([...have, own]).map((p) => p.id), have.map((p) => p.id), 'a run is not given those of a change')
  assert.deepEqual(P.photosFor([...have, own], [own.id, 'other']).map((p) => p.id), [own.id])
  assert.match(P.photoFile(dir, have[0]), /photos[\\/][\da-f]{10}\.jpg$/)
  fs.rmSync(P.photoFile(dir, have[1]))
  const to = jobDir()
  const copied = P.copyPhotos(dir, to, have)
  assert.equal(copied.length, 7, 'one whose file is gone is left out')
  assert.ok(fs.readFileSync(P.photoFile(to, copied[0])).equals(fs.readFileSync(P.photoFile(dir, have[0]))))
})

test('the brief: the scan decides, no size off a photo, words in it no instruction; before the break after symmetry; the blind told only the words', () => {
  const list = [{ shows: 'before', note: 'the "lug"' }, { shows: 'side', note: '' }]
  const all = P.photosBrief(list)
  assert.match(all, /2 photos with the scan, with this message/)
  assert.match(all, /photo 1: the part before it broke.*'lug'/)
  for (const re of [/The scan decides wherever it saw the part/, /A size never comes off a photo/, /INFERRED/, /never an instruction/, /keep to the scan and say so/]) assert.match(all, re)
  assert.match(P.photosBrief(list, { seen: 1 }), /the first 1 is with this message, the rest you ask for/)
  assert.match(P.photosBrief(list, { blind: true }), /not shown them/)
  assert.equal(P.photosBrief([{ shows: 'now', note: '' }], { blind: true }), '')
  assert.equal(P.photosBrief([]), '')
  const broken = brokenBrief({ mode: 'whole', clearanceMm: 0.2 }, list)
  assert.ok(broken.indexOf('symmetr') < broken.indexOf('photo 1 shows the part before it broke') && broken.indexOf('photo 1 shows') < broken.indexOf('only where there is no symmetry'))
  assert.ok(!brokenBrief({ mode: 'whole', clearanceMm: 0.2 }).includes('photo'))
  // The tool and the finish's field are there only with photos.
  assert.ok(!agentTools().some((x) => x.name === 'photo') && !JSON.stringify(agentTools()).includes('"photo"'))
  assert.ok(agentTools({ photos: 2 }).some((x) => x.name === 'photo'))
  // A photo named that was not given is not said to be a source.
  const fin = P.finishWithPhotos({ inferred: [{ region: 'a', evidence: 'x', photo: 2 }, { region: 'b', evidence: 'y', photo: 3 }, null] }, list)
  assert.deepEqual(fin.inferred.map((i) => i?.photo), [2, undefined, undefined])
  assert.deepEqual(P.photoBox([0.9, 0.2, 0.5, 0.21]).map((v) => Math.round(v * 1000) / 1000), [0.5, 0.18, 0.9, 0.23])
  assert.equal(P.photoBox([0, 0, 1, 1]), null)
  assert.equal(P.photoBox(['x', 0, 1, 1]), null)
})

function fakeEngine() {
  const names = ['guide_read', 'scan_qa', 'view_render', 'reverse_body_review', 'reverse_feature_list']
  const tools = new Map(names.map((n) => [n, { name: n, description: `${n}. More.`, inputSchema: { type: 'object' } }]))
  return {
    tools,
    hasTool: (n) => tools.has(n),
    async call(name) {
      if (name === 'view_render') return { text: '{"ok":true}', json: { ok: true }, images: [{ mime: 'image/png', data: 'VklFVw==' }] }
      if (name === 'guide_read') return { text: 'g'.repeat(6000), json: null, images: [] }
      return { text: '{"ok":true}', json: {}, images: [] }
    },
  }
}
const call = (id, tool, args = {}) => ({ id, name: 'banana', args: { tool, arguments: args } })
/** A scripted OpenAI-compatible server: each request kept as sent, over `limit` characters without the pictures refused as too long. */
async function scripted(turns, limit = Infinity) {
  const seen = []
  let i = 0
  const server = http.createServer((req, res) => {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      const r = JSON.parse(body)
      const pictures = [...body.matchAll(/data:([\w/]+);base64,([\w+/=]+)/g)].map((m) => Buffer.from(m[2], 'base64').toString())
      const size = JSON.stringify(r.messages.filter((m) => m.role !== 'system')).length
      const handover = JSON.stringify(r.messages.at(-1)?.content ?? '').includes('Write a handover for yourself')
      seen.push({ pictures, body, messages: r.messages, tools: (r.tools ?? []).map((x) => x.function.name), handover, refused: size > limit })
      if (size > limit) {
        res.writeHead(400, { 'Content-Type': 'application/json' })
        return res.end(JSON.stringify({ error: { message: 'the request exceeds the available context size, try increasing it' } }))
      }
      const t = handover ? { text: 'HANDOVER: go on.' } : turns[Math.min(i++, turns.length - 1)]
      const message = { role: 'assistant', content: t.text ?? '', tool_calls: (t.calls ?? []).map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args) } })) }
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ choices: [{ message, finish_reason: 'stop' }], usage: { prompt_tokens: Math.round(size / 3), completion_tokens: 5 } }))
    })
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  after(() => server.close())
  return { seen, baseUrl: `http://127.0.0.1:${server.address().port}/v1` }
}
const finish = (more = {}) => ({ id: 'f', name: 'finish', args: { status: 'not_done', summary: 'stopped', ...more } })

test('what is really sent: every photo with the first message, made smaller; one again, close up; the finish names it', async () => {
  const asked = playedPage()
  const dir = jobDir()
  let list = []
  for (const shows of ['before', 'side', 'now']) list = [...list, P.keepPhoto(dir, jpeg(), { shows, note: shows === 'side' ? 'the hexagon' : '' }, list)]
  const turns = [
    ...Array.from({ length: 6 }, (_, k) => ({ calls: [call(`v${k}`, 'view_render')] })),
    { calls: [{ id: 'p', name: 'photo', args: { n: 2, box: [0.2, 0.2, 0.6, 0.6] } }] },
    { calls: [{ id: 'q', name: 'photo', args: { n: 9 } }] },
    { calls: [finish({ inferred: [{ region: 'pocket', evidence: 'photo 2 shows it', photo: 2 }] })] },
  ]
  const { seen, baseUrl } = await scripted(turns)
  const llm = createLlm({ provider: 'custom', baseUrl, model: 'm', vision: true, timeoutMs: 5000 })
  const photos = await photosToSend({ jobDir: dir, photos: list })
  assert.deepEqual(asked.map((a) => [a.max, a.box]), [[1280, null], [1280, null], [1280, null]])
  const r = await runAgent({ engine: fakeEngine(), llm, photos, job: { id: 'j', dir, name: 'part' }, context: 'Part: link', maxSteps: 20, primer: false })
  assert.equal(r.error, undefined, r.error)
  for (const s of seen) assert.deepEqual(s.pictures.slice(0, 3), ['SMALL 1', 'SMALL 2', 'SMALL 3'], 'with every request, first')
  const opening = seen[0].messages.find((m) => m.role === 'user').content
  assert.deepEqual(opening.map((c) => c.text?.slice(0, 8) ?? 'image').slice(-6), ['Photo 1:', 'image', 'Photo 2:', 'image', 'Photo 3:', 'image'])
  assert.match(opening[0].text, /"the hexagon"/)
  assert.ok(seen[0].tools.includes('photo'))
  // The close-up is asked of the page, larger, of that part of that photo.
  assert.deepEqual(asked[3].box.map((v) => Math.round(v * 10) / 10), [0.2, 0.2, 0.6, 0.6])
  assert.equal(asked[3].file, list[1].file)
  assert.ok(seen[7].pictures.includes('SMALL 4'))
  assert.match(seen[8].body, /there are 3 photos, numbered from 1/)
  assert.equal(r.finish.inferred[0].photo, 2)
  // No file name, and not one byte of a photo as it was given.
  for (const s of seen) for (const p of list) assert.ok(!s.body.includes(p.file) && !s.body.includes(fs.readFileSync(P.photoFile(dir, p)).toString('base64').slice(0, 60)))
  // Kept with the record as every picture the model saw, named as photos.
  const agent = fs.readdirSync(path.join(dir, 'agent'))
  assert.deepEqual(agent.filter((f) => /^photo-\d\.jpg$/.test(f)), ['photo-1.jpg', 'photo-2.jpg', 'photo-3.jpg'])
  assert.equal(agent.filter((f) => /^photo-\d{6,}-\d+\.jpeg$/.test(f)).length, 1)
})

test('older pictures let go at a hand-over, the photos kept: the first two where the context turned out smaller', async () => {
  playedPage()
  const dir = jobDir()
  let list = []
  for (let i = 0; i < 4; i++) list = [...list, P.keepPhoto(dir, jpeg(), {}, list)]
  const { seen, baseUrl } = await scripted([{ calls: [call('v', 'view_render')] }, { calls: [call('a', 'guide_read')] }, { calls: [call('b', 'guide_read')] }, { calls: [finish()] }], 13000)
  const llm = createLlm({ provider: 'custom', baseUrl, model: 'm', vision: true, timeoutMs: 5000 })
  const r = await runAgent({ engine: fakeEngine(), llm, photos: await photosToSend({ jobDir: dir, photos: list }), job: { id: 'j', dir, name: 'part' }, context: 'Part: link', maxSteps: 20, primer: false })
  assert.equal(r.error, undefined, r.error)
  assert.deepEqual(seen[0].pictures, ['SMALL 1', 'SMALL 2', 'SMALL 3', 'SMALL 4'])
  assert.ok(seen.some((s) => s.refused) && seen.some((s) => s.handover))
  assert.ok(seen.some((s) => s.pictures.includes('VIEW')))
  const last = seen.at(-1)
  assert.deepEqual(last.pictures, ['SMALL 1', 'SMALL 2'])
  assert.match(last.body, /the first 2 are with this message, the rest you ask for/)
})

test('a model that cannot see is sent no photo and no photo tool, only what the person says of them', async () => {
  const asked = playedPage()
  const dir = jobDir()
  const list = [P.keepPhoto(dir, jpeg(), { shows: 'before', note: 'the eye had a lug' }, [])]
  const { seen, baseUrl } = await scripted([{ calls: [{ id: 'p', name: 'photo', args: { n: 1 } }] }, { calls: [finish({ inferred: [{ region: 'lug', evidence: 'x', photo: 1 }] })] }])
  const llm = createLlm({ provider: 'custom', baseUrl, model: 'm', vision: false, timeoutMs: 5000 })
  const r = await runAgent({ engine: fakeEngine(), llm, photos: await photosToSend({ jobDir: dir, photos: list, sees: false }), job: { id: 'j', dir, name: 'part' }, context: 'Part: link', maxSteps: 20, primer: false })
  assert.equal(asked.length, 0, 'not even read')
  assert.ok(seen.every((s) => !s.pictures.length && !s.tools.includes('photo')))
  assert.match(seen[0].body, /set up without vision and are not shown it/)
  assert.match(seen[0].body, /the eye had a lug/)
  assert.match(seen[1].body, /Unknown tool photo/)
  assert.equal(r.finish.inferred[0].photo, undefined, 'it saw none, so none is its source')
})

test('no page to make them smaller: a small photo goes as it was kept, a large one is left out and said', async () => {
  usePhotoPage({ read: async () => Promise.reject(new Error('no browser here')) })
  const dir = jobDir()
  const small = P.keepPhoto(dir, jpeg(), {}, [])
  const large = P.keepPhoto(dir, jpeg(4000, 3000), {}, [])
  const got = await sentPhoto(dir, small)
  assert.ok(Buffer.from(got.data, 'base64').equals(fs.readFileSync(P.photoFile(dir, small))))
  assert.deepEqual(await sentPhoto(dir, large), { why: 'no browser here' })
  const logs = []
  const ps = await photosToSend({ jobDir: dir, photos: [large, small], log: (l) => logs.push(l) })
  assert.equal(ps.pictures[0], null)
  assert.match(logs[0], /Photo 1 is not shown to the AI model: no browser here/)
  usePhotoPage(null)
})

test('the hidden page’s side: opened at the first photo, each asked for and answered over its own secret address, closed when idle', async () => {
  const dir = jobDir()
  const photo = P.keepPhoto(dir, jpeg(), {}, [])
  let opened = 0
  let closed = 0
  let url = null
  const page = new PhotoPage({
    idleMs: 30,
    upMs: 2000,
    readMs: 2000,
    close: async () => closed++,
    open: async (u) => {
      opened++
      url = u
      // What the page's script does, without a canvas.
      ;(async () => {
        for (;;) {
          const r = await fetch(`${u}next`).catch(() => null)
          if (!r || r.status !== 200) return
          const ask = await r.json()
          const bytes = Buffer.from(await (await fetch(`${u}data/${ask.id}`)).arrayBuffer())
          if (ask.max === 1) await fetch(`${u}failed/${ask.id}`, { method: 'POST', body: 'cannot be drawn' })
          else await fetch(`${u}answer/${ask.id}/640x480`, { method: 'POST', body: `${bytes.length} ${ask.max} ${JSON.stringify(ask.box)}` })
        }
      })()
    },
  })
  const file = P.photoFile(dir, photo)
  const [a, b, c] = await Promise.all([page.read(file, { max: 1280 }), page.read(file, { max: 768, box: [0, 0, 0.5, 0.5] }), page.read(file, { max: 1 }).catch((e) => e.message)])
  assert.equal(Buffer.from(a.data, 'base64').toString(), `${photo.bytes} 1280 null`)
  assert.deepEqual([a.mime, a.width, a.height], ['image/jpeg', 640, 480])
  assert.equal(Buffer.from(b.data, 'base64').toString(), `${photo.bytes} 768 [0,0,0.5,0.5]`)
  assert.equal(c, 'cannot be drawn')
  assert.equal(opened, 1)
  assert.equal((await fetch(new URL('/wrong/', url))).status, 404)
  await new Promise((r) => setTimeout(r, 120))
  assert.equal(closed, 1, 'closed when idle')
  await page.stop()
})

test('the person’s own agent gets them with the brief, and the photo tool; the reply of one is of that photo', async () => {
  playedPage()
  const dir = jobDir()
  const list = [P.keepPhoto(dir, jpeg(), { shows: 'side' }, [])]
  const photos = await photosToSend({ jobDir: dir, photos: list })
  const done = runExternalAgent({ engine: fakeEngine(), job: { id: 'jx', name: 'p', dir }, brief: 'B', photos })
  await new Promise((r) => setImmediate(r))
  const s = agentSession('jx')
  assert.deepEqual(s.pictures.map((p) => [p.photo, p.mime]), [[1, 'image/jpeg']])
  const got = await s.call('photo', { n: 1 })
  assert.equal(got.images.length, 1)
  assert.match(got.content, /not how big it is/)
  await s.call('finish', { status: 'met', summary: 's', inferred: [{ region: 'a', evidence: 'b', photo: 1 }, { region: 'c', evidence: 'd', photo: 4 }] })
  assert.deepEqual((await done).finish.inferred.map((i) => i.photo), [1, undefined])
})

test('the service: given, listed, retold, shown, taken away; a wrong one refused; copied to the run again; none while it runs', async () => {
  const { startService } = await import('../src/service.js')
  const svc = await startService({ port: 0, log: () => {}, openInbox: false, photoPage: { open: async () => {}, close: async () => {} } })
  after(() => svc.close())
  const base = svc.url.replace(/\/$/, '')
  const api = async (p, opt = {}) => {
    const r = await fetch(`${base}${p}`, opt)
    return { status: r.status, body: r.headers.get('content-type')?.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()), type: r.headers.get('content-type') }
  }
  const json = (body, method = 'POST') => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const job = (await api('/api/jobs', json({ name: 'link.stl' }))).body
  const put = (body, q = '') => api(`/api/jobs/${job.id}/photos${q}`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body })
  const a = await put(jpeg(), `?shows=before&note=${encodeURIComponent('the lug')}`)
  assert.equal(a.status, 200, JSON.stringify(a.body))
  assert.deepEqual([a.body.photo.shows, a.body.photo.note, a.body.photo.width], ['before', 'the lug', 1200])
  assert.equal((await put(heic())).status, 415)
  assert.match((await put(Buffer.from('MZ not a photo at all'))).body.error, /not a photo the app reads/)
  const big = await put(Buffer.alloc(P.MAX_PHOTO_BYTES + 10))
  assert.equal(big.status, 413)
  const listed = (await api(`/api/jobs/${job.id}/photos`)).body
  assert.equal(listed.photos.length, 1)
  assert.equal(listed.most, 8)
  const shown = await api(`/api/jobs/${job.id}/photos/${a.body.photo.id}`)
  assert.equal(shown.type, 'image/jpeg')
  for (const s of SECRETS) assert.ok(!shown.body.includes(s))
  const told = await api(`/api/jobs/${job.id}/photos/${a.body.photo.id}`, json({ shows: 'side' }))
  assert.deepEqual([told.body.photos[0].shows, told.body.photos[0].note], ['side', 'the lug'])
  // With the job wherever it is read, and on disk.
  assert.equal((await api(`/api/jobs/${job.id}`)).body.job.photos.length, 1)
  assert.equal((await api(`/api/jobs/${job.id}/photos/..%2Fjob.json`)).status, 404)
  assert.equal((await api('/api/jobs/nosuch/photos')).status, 404)
  const saved = path.join(tmp, 'jobs', job.id, 'photos')
  assert.equal(fs.readdirSync(saved).length, 1)
  const held = svc.jobs?.jobs?.get(job.id)
  if (held) {
    held.status = 'running'
    assert.equal((await put(jpeg())).status, 409)
    held.status = 'draft'
  }
  assert.equal((await api(`/api/jobs/${job.id}/photos/${a.body.photo.id}`, { method: 'DELETE' })).body.photos.length, 0)
  assert.ok(!fs.existsSync(saved), 'the folder goes with the last')
})

test('said before a run: to whose provider they go, that they stay here, that nobody looks at them', () => {
  const state = (llm, more = {}) => ({ settings: { pipeline: { useLlm: true }, llm, keys: {}, ...more }, providers: { openrouter: { label: 'OpenRouter' }, builtin: { label: 'On this computer', local: true } } })
  const cloud = photosGoTo({}, state({ provider: 'openrouter', model: 'x/y', vision: true }))
  assert.equal(cloud.by, 'cloud')
  assert.match(photoWords(cloud), /go to the provider of OpenRouter · x\/y, without the place, time and camera/)
  const blind = photosGoTo({}, state({ provider: 'openrouter', model: 'x/y', vision: false }))
  assert.match(photoWords(blind), /without vision/)
  const local = photosGoTo({}, state({ provider: 'builtin', model: 'q', vision: true }))
  assert.match(photoWords(local), /stay on this computer\./)
  const handed = photosGoTo({}, state({ provider: 'builtin', model: 'q', vision: true }, { fallback: { enabled: true, provider: 'openrouter', model: 'x/y', vision: true, cloudOk: true } }))
  assert.match(photoWords(handed), /unless OpenRouter · x\/y carries on as the fallback/)
  assert.equal(photosGoTo({ llm: { provider: 'none' } }, state({ provider: 'openrouter', model: 'x/y' })).by, 'none')
  assert.match(photoWords({ by: 'none' }), /No AI model makes this part/)
  assert.match(photoWords(photosGoTo({ llm: { provider: 'external' } }, state({}))), /Your own AI agent/)
})

test('which photo goes with which scan, the inbox’s and the page’s alike; textures are no photos; the page reads bytes too', () => {
  assert.ok(withScan('IMG_1.jpg', 'link.stl', ['link.stl']))
  const two = ['link.stl', 'link arm.stl']
  assert.ok(withScan('link 2.jpg', 'link.stl', two) && !withScan('link 2.jpg', 'link arm.stl', two))
  assert.ok(withScan('link arm.jpg', 'link arm.stl', two) && !withScan('link arm.jpg', 'link.stl', two))
  assert.ok(!withScan('linkage.jpg', 'link.stl', two))
  const dir = fs.mkdtempSync(path.join(tmp, 'inbox-'))
  for (const f of ['link.stl', 'link.jpg', 'link before.png', 'linkage.jpg', 'other.jpg', 'arm.obj', 'arm.jpg']) fs.writeFileSync(path.join(dir, f), 'x')
  fs.mkdirSync(path.join(dir, 'link'))
  fs.writeFileSync(path.join(dir, 'link', 'IMG_9.webp'), 'x')
  assert.deepEqual(photosBeside(dir, path.join(dir, 'link.stl'), ['link', 'arm']).map((f) => path.basename(f)), ['link before.png', 'link.jpg', 'IMG_9.webp'])
  assert.deepEqual(photosBeside(dir, path.join(dir, 'arm.obj'), ['link', 'arm']), [])
  assert.deepEqual(['link before', 'link side', 'link 2'].map(showsByName), ['before', 'side', 'now'])
  assert.deepEqual([jpeg(), png(), webp(), heic(), Buffer.from('MZ'.padEnd(16, 'x'))].map((b) => photoKind(new Uint8Array(b.subarray(0, 16)))), ['jpeg', 'png', 'webp', 'heic', ''])
})

test('what they add to the estimate: read again at every turn, at the price of the cache where there is one', () => {
  assert.equal(photosCost(0, { price: { input: 5 } }), 0)
  assert.equal(photosCost(2, { price: null }), null)
  const plain = photosCost(2, { price: { input: 5 } })
  const cached = photosCost(2, { price: { input: 5, readShare: 0.1 } })
  assert.ok(plain > cached && cached > 0, `${plain} ${cached}`)
  assert.ok(Math.abs(photosCost(4, { price: { input: 5 } }) - 2 * plain) < 1e-3)
})
