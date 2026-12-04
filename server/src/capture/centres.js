// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Laser line centres in a camera picture (CAPTURE.md Y28, Y106): along each
// row, every bright ridge's centre to a fraction of a pixel. The scanner's
// lines run up and down the picture, so a row crosses each line once.
//
// The centre is the centre of mass of the ridge above 15% of its height over
// the background. Tried on drawn ridges of known place (rounded to 8 bits,
// with noise), that was the closest of five ways: about 0.015 of a pixel
// (median) where half height gave 0.03 and a fitted bell 0.017, and it alone
// held for a line clipped white (0.04 against 0.1 to 0.7). Shared by every
// brand: a picture is 8-bit, row by row.

const RISE = 3 // brightness a falling ridge may rise by, pixel to pixel, as noise

/**
 * The centres of the bright ridges on each row of an 8-bit picture: an array, one entry a row (null for rows not
 * looked at), each a Float64Array of x, left to right. rows.widths holds, the same way, each ridge's width in pixels
 * above its floor: two lines fallen on the same pixels make one ridge wider than either.
 * - minPeak: the least brightness a ridge reaches (48);
 * - minContrast: the least it stands above the darkest pixel within `reach` either side (30);
 * - reach: how far either side the background is looked for, in pixels (6);
 * - level: the share of the ridge's height above which its pixels count (0.15);
 * - maxWidth: the widest a line may be above that, in pixels (24); anything wider is passed over, not split;
 * - rowFrom, rowTo, step: which rows (all; a frame's first row or two may carry a header).
 */
export function lineCentres(pixels, width, height, { minPeak = 48, minContrast = 30, reach = 6, level = 0.15, maxWidth = 24, rowFrom = 0, rowTo = height, step = 1 } = {}) {
  const rows = new Array(height).fill(null)
  const widths = new Array(height).fill(null)
  for (let y = rowFrom; y < rowTo; y += step) {
    const o = y * width
    const found = [], wide = []
    for (let x = reach; x < width - reach; x++) {
      const v = pixels[o + x]
      if (v < minPeak || v < pixels[o + x - 1] || v <= pixels[o + x + 1]) continue
      // A flat top (clipped white) is met at its right end; the ridge is widened both ways below.
      let lo = 255
      for (let d = -reach; d <= reach; d++) lo = Math.min(lo, pixels[o + x + d])
      if (v - lo < minContrast) continue
      const floor = lo + (v - lo) * level
      let a = x, b = x
      // Outwards only while the ridge keeps falling (by more than noise it may not rise): two lines close together,
      // as either side of a step, stay two.
      while (a > 0 && x - a < maxWidth && pixels[o + a - 1] > floor && pixels[o + a - 1] <= pixels[o + a] + RISE) a--
      while (b < width - 1 && b - a < maxWidth && pixels[o + b + 1] > floor && pixels[o + b + 1] <= pixels[o + b] + RISE) b++
      if (b - a >= maxWidth || a === 0 || b === width - 1) {
        // Wider than a line can be (a lit patch, a bloom on a shiny part): not one centre to be had. Passed over whole,
        // so its far side is not taken for another line.
        while (b < width - 1 && pixels[o + b + 1] > floor) b++
        x = b
        continue
      }
      let s = 0, sx = 0
      for (let i = a; i <= b; i++) {
        const w = pixels[o + i] - floor
        s += w
        sx += w * i
      }
      // Each pixel weighs what it stands above that floor, so the centre moves smoothly as the line does.
      found.push(s > 0 ? sx / s : x)
      wide.push(b - a + 1)
      x = b
    }
    rows[y] = Float64Array.from(found)
    widths[y] = Uint8Array.from(wide)
  }
  rows.widths = widths
  return rows
}

/** The centre on row y nearest x, within tol pixels, or null. Rows are sorted, so a binary search finds it. */
export function nearestOnRow(rows, y, x, tol) {
  const row = rows[y]
  if (!row || !row.length) return null
  let lo = 0, hi = row.length - 1
  while (lo < hi) {
    const m = (lo + hi) >> 1
    if (row[m] < x) lo = m + 1
    else hi = m
  }
  let best = null
  for (const i of [lo - 1, lo]) if (i >= 0 && i < row.length && Math.abs(row[i] - x) <= tol && (best === null || Math.abs(row[i] - x) < Math.abs(best - x))) best = row[i]
  return best
}

/**
 * Where the line near (x, y) crosses height y, y not a whole row: its centres on the rows either side, joined by a
 * straight piece. null when either row has none within tol.
 */
export function centreAt(rows, x, y, tol) {
  const y0 = Math.floor(y), t = y - y0
  const a = nearestOnRow(rows, y0, x, tol)
  if (a === null) return null
  if (t === 0) return a
  const b = nearestOnRow(rows, y0 + 1, a, tol)
  if (b === null) return t < 0.5 ? a : null
  return a + t * (b - a)
}
