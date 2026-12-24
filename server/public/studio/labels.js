// SPDX-License-Identifier: AGPL-3.0-only
// The regions' colours, and which region each triangle is of, as it is kept with the part
// (studioregions.js): the numbers squeezed and written as text. In the worker,
// and in the tests; the page takes only its colours.

/** Triangles a row of the picture their colours are laid in: as wide as any card takes. */
export const ROW = 4096

/** A region's colour, by its number: far from those before it. */
export function colourOf(id) {
  const h = ((id * 0.618034) % 1) * 6
  const x = 1 - Math.abs((h % 2) - 1)
  const [r, g, b] = [[1, x, 0], [x, 1, 0], [0, 1, x], [0, x, 1], [x, 0, 1], [1, 0, x]][Math.floor(h)]
  return [r, g, b].map((v) => Math.round(88 + 150 * v))
}

const through = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer())

/** An Int32Array as text. */
export async function packed(label) {
  const bytes = await through(new Uint8Array(label.buffer, label.byteOffset, label.byteLength), new CompressionStream('gzip'))
  let text = ''
  for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768))
  return btoa(text)
}
/** And back. */
export async function unpacked(text) {
  const bytes = await through(Uint8Array.from(atob(text), (c) => c.charCodeAt(0)), new DecompressionStream('gzip'))
  return new Int32Array(bytes.buffer, 0, bytes.length >> 2)
}
