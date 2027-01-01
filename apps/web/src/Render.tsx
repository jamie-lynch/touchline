import { derive, type Contest, type ContestEvent, type Cue } from '@touchline/core'
import { IN_MS, OUT_MS, still } from '@touchline/graphics'
import { useEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import { CueStage, matchAt } from './LiveStage.tsx'
import { api } from './router.ts'

interface Frame {
  cue: Cue
  t: number | null
  out: number | null
}

/** Draws one frame at a time when told to. Only the renderer opens this page. */
export function Render({ id }: { id: string }) {
  const [frame, setFrame] = useState<Frame>()
  const [match, setMatch] = useState<{ setup: Contest; events: ContestEvent[] }>()
  useEffect(() => {
    document.documentElement.classList.add('output')
    const fonts = [600, 700].map((w) => document.fonts.load(`${w} 40px "Barlow Condensed"`))
    void Promise.all([
      api<{ setup: Contest; events: ContestEvent[] }>(`/matches/${id}`),
      ...fonts,
    ]).then(([data]) => {
      flushSync(() => setMatch(data))
      Object.assign(window, {
        touchline: {
          inMs: IN_MS,
          outMs: OUT_MS,
          draw: (cue: Cue, t: number | null, out: number | null) =>
            flushSync(() => setFrame({ cue, t, out })),
        },
      })
    })
  }, [id])
  if (!match || !frame) return null
  const timing = frame.t === null ? still : { t: frame.t, out: frame.out }
  return (
    <CueStage
      match={matchAt(derive(match.setup, match.events), new Date())}
      cue={frame.cue}
      timing={timing}
    />
  )
}
