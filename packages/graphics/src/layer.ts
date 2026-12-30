export const IN_MS = 700
export const OUT_MS = 400

export interface Shown<T> {
  key: string
  content: T
}

/** One place on screen. Holds what is showing and when it arrived or started to leave. */
export interface Layer<T> {
  shown: Shown<T> | null
  inAt: number
  outAt: number | null
}

/** A graphic already on air when the page loads appears settled, without animating in. */
export const settled = <T>(target: Shown<T> | null): Layer<T> => ({
  shown: target,
  inAt: -Infinity,
  outAt: null,
})

/**
 * Moves a layer towards its target. The same graphic updates in place; a different one waits for
 * the old one to leave. A graphic on its way out keeps the last content it had.
 */
export function advance<T>(layer: Layer<T>, target: Shown<T> | null, now: number): Layer<T> {
  const { shown, outAt } = layer
  if (shown && outAt !== null)
    return now - outAt < OUT_MS
      ? layer
      : advance({ shown: null, inAt: -Infinity, outAt: null }, target, now)
  if (!shown) return target ? { shown: target, inAt: now, outAt: null } : layer
  if (target?.key === shown.key)
    return target.content === shown.content ? layer : { ...layer, shown: target }
  return { ...layer, outAt: now }
}

export const moving = <T>(l: Layer<T>, now: number): boolean =>
  l.shown !== null && (l.outAt !== null || now - l.inAt < IN_MS)

/** Where a graphic is in its life. Everything that moves is worked out from these two numbers. */
export interface Timing {
  /** Milliseconds since it came on. */
  t: number
  /** Milliseconds since it started to leave, or null. */
  out: number | null
}

export const timing = <T>(l: Layer<T>, now: number): Timing => ({
  t: now - l.inAt,
  out: l.outAt === null ? null : now - l.outAt,
})

export const still: Timing = { t: Infinity, out: null }

const clamp = (n: number) => Math.min(1, Math.max(0, n))

/**
 * How visible part of a graphic is, from 0 to 1. Parts can start late, but all are in by IN_MS
 * and all leave together.
 */
export function reveal({ t, out }: Timing, delay = 0): number {
  const arrive = 1 - (1 - clamp((t - delay) / (IN_MS - delay))) ** 3
  return out === null ? arrive : arrive * (1 - clamp(out / OUT_MS) ** 2)
}
