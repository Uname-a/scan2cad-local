// SPDX-License-Identifier: AGPL-3.0-only
// A repeatability study (CAPTURE.md Y93): how far the whole chain, scanner,
// person and app, can be trusted on your own part. The same parts scanned
// several times by several people under one measuring plan, and for each
// dimension how much of its tolerance the scatter takes, split into repeat
// (the same person again) and person (another one).
//
// The method is the published one, gauge R&R by the analysis of variance
// (AIAG, Measurement Systems Analysis, 4th edition; ISO 22514-7 names the
// same shares): the part's and the person's effects, and their product, which
// is put with the repeats where it does not stand out (FOLD). A share is six
// standard deviations over the tolerance: under a tenth is good, over three
// tenths is not fit for that dimension.
//
// Three people say little about people. So beside each share stands the range
// it lies in, 95 in 100, by the sum of the mean squares it is made of
// (Graybill and Wang's bounds). The verdict is the method's own, on the share.

import { csvOf } from './csv.js'
import { readingsOf } from './plancharts.js'

/** Of the tolerance: under GOOD the measuring is good, over UNFIT it is not fit. */
export const GOOD = 0.1
export const UNFIT = 0.3
/** The study the method asks for: parts, people, times each. */
export const USUAL = { parts: 10, people: 3, times: 3 }
/** The part and person's product counts for itself where chance alone gives one so large less often than this. */
const FOLD = 0.25
const round = (v, d = 6) => (Number.isFinite(v) ? Number(v.toFixed(d)) : null)
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length

/** ln Γ, by Lanczos. */
function lnGamma(x) {
  const c = [76.18009172947146, -86.50532032941678, 24.01409824083091, -1.231739572450155, 0.001208650973866179, -0.000005395239384953]
  const t = x + 5.5 - (x + 0.5) * Math.log(x + 5.5)
  return -t + Math.log((2.5066282746310007 * c.reduce((s, v, i) => s + v / (x + 1 + i), 1.000000000190015)) / x)
}
/** The chance of a chi-square value under x, with df degrees of freedom: the series, which holds for every x asked here. */
function chi2Under(x, df) {
  const a = df / 2
  const h = x / 2
  if (!(h > 0)) return 0
  let term = 1 / a
  let sum = term
  for (let n = 1; n < 5000 && term > sum * 1e-15; n++) sum += term *= h / (a + n)
  return Math.min(1, sum * Math.exp(-h + a * Math.log(h) - lnGamma(a)))
}
/** The chi-square value under which p of them lie. */
export function chi2At(p, df) {
  let [low, high] = [0, df + 10 * Math.sqrt(2 * df) + 40]
  for (let i = 0; i < 80; i++) {
    const m = (low + high) / 2
    if (chi2Under(m, df) < p) low = m
    else high = m
  }
  return (low + high) / 2
}
/** How often chance alone gives an F as large, with a and b degrees of freedom: the incomplete beta by its continued fraction. */
export function fOver(f, a, b) {
  if (!(f > 0)) return 1
  const x = b / (b + a * f)
  const part = (x, p, q) => {
    const tiny = 1e-300
    let c = 1
    let d = 1 - ((p + q) * x) / (p + 1)
    d = 1 / (Math.abs(d) < tiny ? tiny : d)
    let h = d
    for (let m = 1; m < 500; m++) {
      for (const k of [(m * (q - m) * x) / ((p + 2 * m - 1) * (p + 2 * m)), (-(p + m) * (p + q + m) * x) / ((p + 2 * m) * (p + 2 * m + 1))]) {
        d = 1 + k * d
        d = 1 / (Math.abs(d) < tiny ? tiny : d)
        c = 1 + k / c
        if (Math.abs(c) < tiny) c = tiny
        h *= d * c
      }
      if (Math.abs(d * c - 1) < 1e-14) break
    }
    return (h * Math.exp(lnGamma(p + q) - lnGamma(p) - lnGamma(q) + p * Math.log(x) + q * Math.log(1 - x))) / p
  }
  return x < (b / 2 + 1) / (a / 2 + b / 2 + 2) ? part(x, b / 2, a / 2) : 1 - part(1 - x, a / 2, b / 2)
}

/**
 * The runs that make a whole table, each person each part as often as every other: rows [{ part, person, value }], in the
 * order they were measured → { parts, people, times, cells: cells[part][person] = [values], left }, or null. A part not everyone
 * has twice is left out, and a person whose parts are so few that more is left without them; of a cell with more, the last count.
 */
export function wholeTable(rows) {
  const cells = new Map()
  for (const r of rows) {
    const key = JSON.stringify([r.part, r.person])
    cells.set(key, [...(cells.get(key) ?? []), r.value])
  }
  const has = (part, person) => cells.get(JSON.stringify([part, person])) ?? []
  const all = [...new Set(rows.map((r) => r.part))]
  let people = [...new Set(rows.map((r) => r.person))]
  let best = null
  for (; people.length; ) {
    const parts = all.filter((p) => people.every((w) => has(p, w).length >= 2))
    if (parts.length >= 2 && parts.length * people.length > (best ? best.parts.length * best.people.length : 0)) best = { parts, people }
    const done = (w) => all.filter((p) => has(p, w).length >= 2).length
    const least = Math.min(...people.map(done))
    const out = people.findLast((w) => done(w) === least)
    people = people.filter((w) => w !== out)
  }
  if (!best) return null
  const { parts } = best
  const times = Math.min(...parts.flatMap((p) => best.people.map((w) => has(p, w).length)))
  return { ...best, times, cells: parts.map((p) => best.people.map((w) => has(p, w).slice(-times))), left: rows.length - parts.length * best.people.length * times }
}

/** The range, 95 in 100, of a sum of mean squares times what each counts for: terms [[weight, mean square, degrees of freedom]]. */
function rangeOf(terms) {
  const at = terms.reduce((s, [w, ms]) => s + w * ms, 0)
  const by = (side) => Math.sqrt(terms.reduce((s, [w, ms, df]) => s + ((df / chi2At(side, df) - 1) * w * ms) ** 2, 0))
  return [Math.sqrt(Math.max(0, at - by(0.975))), Math.sqrt(at + by(0.025))]
}

/**
 * The study's figures of one dimension, from its whole table: standard deviations of repeat, person, both and part, the
 * mean squares behind them, and how many groups of parts it can tell apart (the method's 1.41 × part over both).
 * With one person, person and both are null: only the repeats are known.
 */
export function varianceOf({ cells }) {
  const [p, o, r] = [cells.length, cells[0].length, cells[0][0].length]
  const grand = mean(cells.flat(2))
  const cell = cells.map((row) => row.map(mean))
  const ofPart = cell.map(mean)
  const ofPerson = cell[0].map((_, j) => mean(cell.map((row) => row[j])))
  const sum = (a, f) => a.reduce((s, v, i) => s + f(v, i), 0)
  const ssPart = o * r * sum(ofPart, (m) => (m - grand) ** 2)
  const ssPerson = p * r * sum(ofPerson, (m) => (m - grand) ** 2)
  const ssBoth = r * sum(cell, (row, i) => sum(row, (m, j) => (m - ofPart[i] - ofPerson[j] + grand) ** 2))
  const ssRepeat = sum(cells, (row, i) => sum(row, (c, j) => sum(c, (v) => (v - cell[i][j]) ** 2)))
  const dfRepeat = p * o * (r - 1)
  const msRepeat = ssRepeat / dfRepeat
  const msPart = ssPart / (p - 1)
  if (o === 1) {
    const part = Math.max(0, (msPart - msRepeat) / r)
    return { repeat: Math.sqrt(msRepeat), person: null, both: null, part: Math.sqrt(part), groups: null, folded: null, range: rangeOf([[1, msRepeat, dfRepeat]]) }
  }
  const dfBoth = (p - 1) * (o - 1)
  const msBoth = ssBoth / dfBoth
  const chance = msRepeat > 0 ? fOver(msBoth / msRepeat, dfBoth, dfRepeat) : 0
  const folded = chance > FOLD
  const msPerson = ssPerson / (o - 1)
  const df = folded ? dfRepeat + dfBoth : dfRepeat
  const repeat = folded ? (ssRepeat + ssBoth) / df : msRepeat
  const over = folded ? repeat : msBoth
  // The person's share holds the product with the part too: it is the person's hand on that part.
  const product = folded ? 0 : Math.max(0, (msBoth - msRepeat) / r)
  const person = Math.max(0, (msPerson - over) / (p * r)) + product
  const part = Math.max(0, (msPart - over) / (o * r))
  const both = repeat + person
  // The same sum, by its mean squares: what its range is worked out from.
  const terms = folded ? [[1 / (p * r), msPerson, o - 1], [1 - 1 / (p * r), repeat, df]] : [[1 / (p * r), msPerson, o - 1], [(p - 1) / (p * r), msBoth, dfBoth], [(r - 1) / r, msRepeat, dfRepeat]]
  const [low, high] = rangeOf(terms)
  return { repeat: Math.sqrt(repeat), person: Math.sqrt(person), both: Math.sqrt(both), part: Math.sqrt(part), groups: both > 0 ? Math.floor(1.41 * Math.sqrt(part / both)) : null, folded, range: [Math.min(low, Math.sqrt(both)), Math.max(high, Math.sqrt(both))] }
}

/**
 * One dimension's study: rows as wholeTable takes them, its limits. shares: of the tolerance, six standard deviations each;
 * verdict: 'good', 'some' (between: by what it is for), 'unfit', null where that cannot be told: too few runs, one limit
 * alone, or one person, whose repeats alone can still show it unfit.
 */
export function studyOf(rows, { lower, upper }) {
  const table = wholeTable(rows)
  if (!table) return { runs: rows.length, left: rows.length, parts: 0, people: [], times: 0, shares: null, verdict: null }
  const v = varianceOf(table)
  const width = Number.isFinite(lower) && Number.isFinite(upper) && upper > lower ? upper - lower : null
  const share = (sd) => (width && sd !== null ? round((6 * sd) / width, 4) : null)
  const known = v.both ?? v.repeat
  const s = share(known)
  return {
    runs: rows.length,
    left: table.left,
    parts: table.parts.length,
    people: table.people,
    times: table.times,
    repeat: round(v.repeat),
    person: round(v.person),
    both: round(v.both),
    part: round(v.part),
    groups: v.groups,
    folded: v.folded,
    shares: width ? { repeat: share(v.repeat), person: share(v.person), both: share(v.both), low: share(v.range[0]), high: share(v.range[1]) } : null,
    verdict: s === null ? null : s > UNFIT ? 'unfit' : v.both === null ? null : s < GOOD ? 'good' : 'some',
  }
}

/** A plan's study from its history: { from, to, on, runs, unnamed (no number or no person), again (the same scan twice), people: [{ name, runs, parts }], usual, dimensions } or null, none begun. */
export function studyFrom(plan, history) {
  const { from, to = null } = plan.study ?? {}
  if (!from) return null
  const within = history.filter((l) => l.at >= from && (!to || l.at <= to) && !l.error).reverse().sort((a, b) => a.at.localeCompare(b.at))
  const named = within.filter((l) => l.serial && l.inspector)
  // One scan measured twice repeats nothing but the arithmetic: every value the same to the last digit.
  const seen = new Set()
  const runs = named.filter((l) => {
    const key = JSON.stringify((l.items ?? []).map((x) => [x.id, x.value]))
    if ((l.items ?? []).some((x) => Number.isFinite(x.value)) && seen.has(key)) return false
    return seen.add(key)
  })
  const partOf = (l) => l.serial.toLowerCase()
  const personOf = (l) => l.inspector.toLowerCase()
  // As first written.
  const names = new Map()
  for (const l of runs) if (!names.has(personOf(l))) names.set(personOf(l), l.inspector)
  const dimensions = readingsOf(plan, runs).map(({ readings, others, unread, ...d }) => {
    const s = studyOf(readings.map((x) => ({ part: partOf(x.of), person: personOf(x.of), value: x.value })), d)
    return { ...d, others, unread, ...s, people: s.people.map((p) => names.get(p)) }
  })
  return { from, to, on: !to, runs: runs.length, unnamed: within.length - named.length, again: named.length - runs.length, people: [...names].map(([key, name]) => ({ name, runs: runs.filter((l) => personOf(l) === key).length, parts: new Set(runs.filter((l) => personOf(l) === key).map(partOf)).size })), usual: USUAL, good: GOOD, unfit: UNFIT, dimensions }
}

const WORD = { good: 'good: under a tenth of its tolerance', some: 'between: by what it is for', unfit: 'not fit for this dimension: over three tenths of its tolerance' }
/** What a dimension without a verdict lacks, for the CSV. */
const lacks = (d) => (!d.parts ? 'cannot be told: each person has to scan the same two parts or more, twice or more' : !d.shares ? 'cannot be told: it has one limit only' : 'cannot be told: one person only')

/** The study as a CSV: what it is of, a line a dimension, then every run it is made of. */
export function studyCsv(plan, history) {
  const s = studyFrom(plan, history)
  if (!s) return csvOf([['No study was begun']])
  const pct = (v) => (Number.isFinite(v) ? round(100 * v, 2) : null)
  const rows = [['plan', plan.name], ['plan_rev', plan.rev], ['cad_part', plan.part.file], ['from', s.from], ['to', s.to], ['method', 'gauge R&R, analysis of variance; shares are 6 standard deviations of the tolerance'], ['runs', s.runs], ['people', s.people.map((p) => p.name).join('; ')], ['units', 'mm, deg'], []]
  rows.push(['dimension', 'what', 'lower', 'upper', 'parts', 'people', 'times', 'runs_left_out', 'repeat_sd', 'person_sd', 'both_sd', 'part_sd', 'repeat_pct', 'person_pct', 'both_pct', 'from_pct', 'to_pct', 'groups_told_apart', 'result'])
  for (const d of s.dimensions) rows.push([d.name, d.of, d.lower, d.upper, d.parts, d.people.length, d.times, d.left + d.others + d.unread, d.repeat, d.person, d.both, d.part, pct(d.shares?.repeat), pct(d.shares?.person), pct(d.shares?.both), pct(d.shares?.low), pct(d.shares?.high), d.groups, WORD[d.verdict] ?? lacks(d)])
  rows.push([], ['when', 'scan', 'number', 'person', ...s.dimensions.map((d) => d.name)])
  for (const l of [...history].reverse()) if (l.at >= s.from && (!s.to || l.at <= s.to) && !l.error) rows.push([l.at, l.scan, l.serial, l.inspector, ...s.dimensions.map((d) => l.items?.find((x) => x.kind === d.kind && x.id === d.id)?.value)])
  return csvOf(rows)
}

/** The dimensions a study found the measuring not fit for, by their names: said on the papers of each part the plan measures after it. */
export const unfitIn = (plan, history) => (studyFrom(plan, history)?.dimensions ?? []).filter((d) => d.verdict === 'unfit').map((d) => ({ id: d.id, name: d.name, share: d.shares.both ?? d.shares.repeat }))
