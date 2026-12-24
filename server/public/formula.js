// SPDX-License-Identifier: AGPL-3.0-only
// What a formula comes to: "rows * 25 + 1", "round(width / pitch)". The
// engine works its formulas out itself and has the last word on them; this is
// for what must be known before the engine is asked (copies.js). Numbers with
// or without a unit, names, + - * / ^, brackets and the engine's functions;
// lengths come out in mm and angles in degrees. Whether the kinds agree is not
// looked at: the engine refuses those. No page needed: the service reads it.

const TURN = 180 / Math.PI
const UNITS = new Map([['mm', 1], ['cm', 10], ['m', 1000], ['in', 25.4], ['deg', 1], ['rad', TURN]])
const CONSTANTS = new Map([['pi', Math.PI], ['e', Math.E]])
const FUNCTIONS = new Map(Object.entries({
  sin: (a) => Math.sin(a / TURN),
  cos: (a) => Math.cos(a / TURN),
  tan: (a) => Math.tan(a / TURN),
  asin: (a) => Math.asin(a) * TURN,
  acos: (a) => Math.acos(a) * TURN,
  atan: (a) => Math.atan(a) * TURN,
  atan2: (a, b) => Math.atan2(a, b) * TURN,
  sqrt: Math.sqrt,
  abs: Math.abs,
  min: Math.min,
  max: Math.max,
  floor: Math.floor,
  ceil: Math.ceil,
  round: Math.round,
  pow: Math.pow,
}))
/** Characters the engine reads as another. */
const SAME = { '×': '*', '·': '*', '÷': '/', ':': '/', '−': '-', '°': ' deg ' }
const LONGEST = 1000

/** The number a formula comes to, NaN where it comes to none. valueOf(name): a parameter's value, NaN or undefined for none. */
export function worksOutTo(text, valueOf = () => NaN) {
  const src = String(text ?? '').slice(0, LONGEST + 1).replace(/[×·÷:−°]/g, (c) => SAME[c])
  if (src.length > LONGEST) return NaN
  const words = src.match(/(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|[A-Za-z_]\w*|\S/g) ?? []
  let i = 0
  const take = (w) => words[i] === w && Boolean(++i)
  const need = (w) => {
    if (!take(w)) throw new SyntaxError(`no ${w}`)
  }
  const sum = () => {
    let v = product()
    for (;;) {
      if (take('+')) v += product()
      else if (take('-')) v -= product()
      else return v
    }
  }
  const product = () => {
    let v = signed()
    for (;;) {
      if (take('*')) v *= signed()
      else if (take('/')) v /= signed()
      else return v
    }
  }
  // A sign goes over a power: -2^2 is -4.
  const signed = () => (take('-') ? -signed() : take('+') ? signed() : power())
  // And a power to the right: 2^3^2 is 2^9.
  const power = () => {
    const v = one()
    return take('^') ? v ** signed() : v
  }
  const unit = () => UNITS.get(words[i]) ?? null
  const measured = (v) => {
    const u = unit()
    if (u === null) return v
    i++
    return v * u
  }
  const one = () => {
    const w = words[i++]
    if (w === undefined) throw new SyntaxError('nothing')
    if (w === '(') {
      const v = sum()
      need(')')
      return v
    }
    if (/^[\d.]/.test(w)) return measured(Number(w))
    if (words[i] === '(' && FUNCTIONS.has(w)) {
      i++
      const given = [sum()]
      while (take(',')) given.push(sum())
      need(')')
      return FUNCTIONS.get(w)(...given)
    }
    if (CONSTANTS.has(w)) return measured(CONSTANTS.get(w))
    return UNITS.get(w) ?? Number(valueOf(w) ?? NaN)
  }
  try {
    const v = sum()
    return i === words.length && Number.isFinite(v) ? v : NaN
  } catch {
    // Not written as a formula is, or nested past what can be read.
    return NaN
  }
}

/** The parameters' values by name, each worked out from its formula as it stands; one that cannot be is taken at the value it is said to have. parameters: [{ name, expression, value }]. */
export function valuesOf(parameters = []) {
  const named = new Map(parameters.map((p) => [p.name, p]))
  const known = new Map()
  const valueOf = (name) => {
    if (known.has(name)) return known.get(name)
    const p = named.get(name)
    if (!p) return NaN
    // One that reads itself has no value.
    known.set(name, NaN)
    const v = worksOutTo(p.expression, valueOf)
    known.set(name, Number.isNaN(v) ? Number(p.value ?? NaN) : v)
    return known.get(name)
  }
  return valueOf
}
