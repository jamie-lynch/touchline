import { readClock, type Cue, type Derived, type Team } from '@touchline/core'
import {
  advance,
  bugContent,
  captionContent,
  fullContent,
  moving,
  settled,
  Stage,
  STAGE,
  still,
  timing,
  type Layer,
  type Match,
  type StageProps,
  type Timing,
} from '@touchline/graphics'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { MatchClient, Snapshot } from './client.ts'

/** The match as the graphics see it, with the clock read once. */
export const matchAt = (d: Derived, now: Date): Match => ({
  ...d,
  clockMs:
    d.shape === 'timed'
      ? readClock(d.state.clock, now)
      : d.shape === 'field' && d.state.current?.startedAt
        ? Math.max(0, now.getTime() - d.state.current.startedAt)
        : 0,
})

const keyed = <T,>(cue: Cue | undefined, content: T | null) =>
  cue && content ? { key: JSON.stringify(cue), content } : null

/** What is on air, moving as it comes and goes. */
export function LiveStage({ client, match }: { client: MatchClient; match: Snapshot }) {
  const [, redraw] = useState(0)
  const layers = useRef<{
    bug: Layer<NonNullable<StageProps['bug']>['content']>
    caption: Layer<NonNullable<StageProps['caption']>['content']>
    full: Layer<NonNullable<StageProps['full']>['content']>
  }>(undefined)
  const scores = useRef<Record<Team, { value: number; at: number }>>(undefined)

  const now = performance.now()
  const { air } = match
  const points = match.shape === 'timed' ? match.state.score : { home: 0, away: 0 }
  const m = matchAt(match, client.now())
  const target = {
    // The bug steps aside for a full-screen graphic, and comes back afterwards.
    bug: air.bug && !air.full ? { key: 'bug', content: bugContent(m) } : null,
    caption: keyed(air.caption?.cue, air.caption && captionContent(m, air.caption.cue)),
    full: keyed(air.full?.cue, air.full && fullContent(m, air.full.cue)),
  }
  const l = layers.current
  layers.current = l
    ? {
        bug: advance(l.bug, target.bug, now),
        caption: advance(l.caption, target.caption, now),
        full: advance(l.full, target.full, now),
      }
    : { bug: settled(target.bug), caption: settled(target.caption), full: settled(target.full) }
  const { bug, caption, full } = layers.current

  const before = scores.current
  const track = (t: Team) =>
    before?.[t].value === points[t] ? before[t] : { value: points[t], at: before ? now : -Infinity }
  scores.current = { home: track('home'), away: track('away') }

  const busy = moving(bug, now) || moving(caption, now) || moving(full, now)
  useEffect(() => {
    const draw = () => redraw((n) => n + 1)
    if (busy) {
      const frame = requestAnimationFrame(draw)
      return () => cancelAnimationFrame(frame)
    }
    // Between moves, only the clock changes.
    const tick = setTimeout(draw, 100)
    return () => clearTimeout(tick)
  })

  const part = <T,>(layer: Layer<T>) =>
    layer.shown ? { content: layer.shown.content, timing: timing(layer, now) } : undefined
  const shownBug = part(bug)
  return (
    <Stage
      bug={
        shownBug && {
          ...shownBug,
          changed: { home: now - scores.current.home.at, away: now - scores.current.away.at },
        }
      }
      caption={part(caption)}
      full={part(full)}
    />
  )
}

/** One graphic standing still, for preview. */
export function StillStage({
  client,
  match,
  cue,
}: {
  client: MatchClient
  match: Snapshot
  cue: Cue | undefined
}) {
  return cue ? (
    <CueStage match={matchAt(match, client.now())} cue={cue} timing={still} />
  ) : (
    <Stage />
  )
}

/** One graphic at a point in its life. */
export function CueStage({ match, cue, timing }: { match: Match; cue: Cue; timing: Timing }) {
  if (cue.type === 'event' || cue.type === 'name') {
    const content = captionContent(match, cue)
    return <Stage caption={content ? { content, timing } : undefined} />
  }
  return <Stage full={{ content: fullContent(match, cue), timing }} />
}

/** Scales the 1920 by 1080 stage to the width available. */
export function Monitor({ children, pitch }: { children: ReactNode; pitch?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(0)
  useEffect(() => {
    const watch = new ResizeObserver(([e]) => setScale(e!.contentRect.width / STAGE.width))
    watch.observe(box.current!)
    return () => watch.disconnect()
  }, [])
  return (
    <div className="monitor" ref={box}>
      {pitch && <Pitch />}
      <div style={{ transform: `scale(${scale})` }}>{children}</div>
    </div>
  )
}

/** Stands in for the camera, so graphics can be judged against something. */
function Pitch() {
  return (
    <svg viewBox="0 0 1600 900" preserveAspectRatio="none" aria-hidden="true">
      <rect width="1600" height="400" fill="#8fc3de" />
      <path d="M0 230Q400 170 800 190T1600 215V390H0Z" fill="#41596b" />
      <rect y="352" width="1600" height="40" fill="#0b2a18" />
      <rect y="390" width="1600" height="510" fill="#1e7a3c" />
      <g fill="#2a8c49">
        <path d="M360 390H460L-240 900H-540Z" />
        <path d="M560 390H660L330 900H40Z" />
        <path d="M760 390H860L920 900H630Z" />
        <path d="M960 390H1060L1510 900H1210Z" />
        <path d="M1160 390H1260L2100 900H1800Z" />
      </g>
      <path d="M0 470H1600" stroke="#fff" strokeWidth="5" />
      <path d="M0 760L1600 706" stroke="#fff" strokeWidth="16" />
    </svg>
  )
}
