import {
  captionCue,
  describeEvent,
  formatMinute,
  sportOf,
  type AirChange,
  type Cue,
} from '@touchline/core'
import { captionContent } from '@touchline/graphics'
import { useEffect, useRef, useState } from 'react'
import { isDemo } from './backend.ts'
import type { MatchClient, Snapshot } from './client.ts'
import { keepKeysFree, typing } from './keys.ts'
import { LiveStage, Monitor, StillStage } from './LiveStage.tsx'
import { api, go, href } from './router.ts'
import { useMatch, useNow } from './useMatch.ts'

export function Graphics({ id }: { id: string }) {
  const { client, match } = useMatch(id, true)
  if (!match)
    return (
      <main className="page">
        <h1>Loading match</h1>
        <p>
          If this takes more than a moment, check that the server is running and the link is right.
        </p>
        <button onClick={() => go('/')}>All matches</button>
      </main>
    )
  return <Panel client={client} match={match} />
}

interface Preview {
  cue: Cue
  /** Lined up by the match rather than chosen by hand, so a newer event may replace it. */
  auto: boolean
}

const same = (a: Cue | undefined, b: Cue | undefined) => JSON.stringify(a) === JSON.stringify(b)

function Panel({ client, match }: { client: MatchClient; match: Snapshot }) {
  const { setup, state, air } = match
  const sport = sportOf(setup)
  const now = useNow(client)
  const [preview, setPreview] = useState<Preview>()
  const [timed, setTimed] = useState(true)
  const [seconds, setSeconds] = useState('8')
  const [name, setName] = useState('')
  const [role, setRole] = useState('')
  const [error, setError] = useState('')

  // Line up a caption for each new score, card or sub, unless something was chosen by hand.
  const seen = useRef(new Set(state.timeline.map((t) => t.event.id)))
  useEffect(() => {
    const fresh = state.timeline.filter((t) => !seen.current.has(t.event.id))
    for (const t of fresh) seen.current.add(t.event.id)
    // An ordinary foul isn't worth a caption unless it is asked for.
    const worth = fresh.filter((t) => t.event.type !== 'foul' || t.fouledOut)
    const latest = worth.toSorted((a, b) => a.event.seq - b.event.seq).at(-1)
    if (latest)
      setPreview((p) =>
        p && !p.auto ? p : { auto: true, cue: { type: 'event', eventId: latest.event.id } },
      )
  }, [state.timeline])

  // Drop a lined-up caption if its entry is voided.
  const m = { setup, state, clockMs: 0 }
  const cue =
    preview?.cue.type === 'event' && !captionContent(m, preview.cue) ? undefined : preview?.cue

  const send = async (change: AirChange) => {
    setError('')
    try {
      await api(`/matches/${setup.id}/air`, 'POST', change)
      return true
    } catch (e) {
      setError((e as Error).message)
      return false
    }
  }
  const take = async () => {
    if (!cue) return
    const hold = Number(seconds)
    if (timed && !(hold >= 1 && hold <= 600))
      return setError('Captions can stay up for 1 to 600 seconds')
    const sent =
      cue.type === 'event' || cue.type === 'name'
        ? await send({ slot: 'caption', cue, ...(timed && { holdMs: Math.round(hold * 1000) }) })
        : await send({ slot: 'full', cue })
    // Something new may have been lined up while that was being sent.
    if (sent) setPreview((p) => (same(p?.cue, cue) ? undefined : p))
  }
  const clear = async () => {
    if (air.caption) await send({ slot: 'caption', cue: null })
    if (air.full) await send({ slot: 'full', cue: null })
  }
  const choose = (next: Cue) => setPreview({ cue: next, auto: false })
  const fulls: { key: string; label: string; cue: Cue }[] = [
    { key: 'S', label: 'Score and scorers', cue: { type: 'score' } },
    { key: 'D', label: 'Match stats', cue: { type: 'stats' } },
    { key: 'T', label: 'Timeline', cue: { type: 'timeline' } },
    { key: 'F', label: `${setup.teams.home.name} line-up`, cue: { type: 'lineup', team: 'home' } },
    { key: 'J', label: `${setup.teams.away.name} line-up`, cue: { type: 'lineup', team: 'away' } },
  ]

  const handler = useRef<(e: KeyboardEvent) => void>(undefined)
  handler.current = (e) => {
    const t = e.target
    if (typing(t)) {
      // Leaves the field, so the next key is a shortcut again. The name form handles its own Enter.
      const form = (t as HTMLElement).closest('form')
      if (e.key === 'Escape' || (e.key === 'Enter' && !form)) (t as HTMLElement).blur()
      return
    }
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return
    if (e.key === 'Enter') {
      if (t instanceof HTMLElement && t.closest('button, a')) return
      void take()
    } else if (e.key === 'Escape') void clear()
    else if (e.key.toLowerCase() === 'b') void send({ slot: 'bug', on: !air.bug })
    else {
      const full = fulls.find((f) => f.key === e.key.toUpperCase())
      if (!full) return
      choose(full.cue)
    }
    e.preventDefault()
  }
  useEffect(() => {
    const listen = (e: KeyboardEvent) => handler.current!(e)
    addEventListener('keydown', listen)
    return () => removeEventListener('keydown', listen)
  }, [])

  const left = air.caption?.until
    ? Math.max(0, Math.ceil((Date.parse(air.caption.until) - now.getTime()) / 1000))
    : undefined
  const events = state.timeline
    .toSorted((a, b) => b.event.seq - a.event.seq)
    .map(({ event }) => ({ event, cue: { type: 'event', eventId: event.id } as const }))
  const output = href(`/match/${setup.id}/output`)
  const busy = air.caption !== null || air.full !== null
  return (
    <div className="control" onMouseDown={keepKeysFree}>
      <header>
        <h1>
          {setup.teams.home.name} v {setup.teams.away.name}
        </h1>
        <span role="status" className={match.connected ? '' : 'bad'}>
          {match.connected ? 'Connected' : 'Not connected'}
        </span>
        <button onClick={() => go(`/match/${setup.id}/operate`)}>Operate</button>
        <button onClick={() => go('/')}>All matches</button>
      </header>
      <section aria-label="Preview">
        <h2>Preview</h2>
        <Monitor pitch>
          <StillStage client={client} match={match} cue={cue} />
        </Monitor>
        <div className="buttons">
          <button className="primary big" disabled={!cue} onClick={() => void take()}>
            <kbd>Enter</kbd>Take on air
          </button>
          <button disabled={!cue} onClick={() => setPreview(undefined)}>
            Empty preview
          </button>
        </div>
      </section>
      <section aria-label="On air" className={busy || air.bug ? 'hot' : ''}>
        <h2>On air</h2>
        <Monitor pitch>
          <LiveStage client={client} match={match} />
        </Monitor>
        <div className="buttons">
          <button className="big" disabled={!busy} onClick={() => void clear()}>
            <kbd>Esc</kbd>
            {left === undefined ? 'Clear' : `Clear, or wait ${left} s`}
          </button>
          <button
            className="big"
            aria-pressed={air.bug}
            onClick={() => void send({ slot: 'bug', on: !air.bug })}
          >
            <kbd>B</kbd>Score bug {air.bug ? 'on' : 'off'}
          </button>
        </div>
      </section>
      <p role="alert" className="error">
        {error}
      </p>
      <section>
        <h2>Match captions</h2>
        <div className="hold">
          <label className="choice">
            <input type="checkbox" checked={timed} onChange={(e) => setTimed(e.target.checked)} />
            Take captions off after
          </label>
          <input
            id="hold"
            type="number"
            min="1"
            max="600"
            aria-label="Seconds"
            disabled={!timed}
            value={seconds}
            onChange={(e) => setSeconds(e.target.value)}
          />
          seconds
        </div>
        <ol className="cues">
          {events.map(({ event, cue: c }) => (
            <li key={event.id}>
              <button aria-pressed={same(c, cue)} onClick={() => choose(c)}>
                <span>{formatMinute(sport, event.period, event.clockMs)}</span>
                <i style={{ background: setup.teams[event.team].colour }} />
                {describeEvent(setup, event)}
              </button>
            </li>
          ))}
        </ol>
        {events.length === 0 && (
          <p>
            Scores, {sport.fouls ? 'fouls' : 'cards'} and substitutions appear here as they happen.
          </p>
        )}
      </section>
      <section>
        <h2>Full screen</h2>
        <div className="buttons">
          {fulls.map((f) => (
            <button key={f.key} aria-pressed={same(f.cue, cue)} onClick={() => choose(f.cue)}>
              <kbd>{f.key}</kbd>
              {f.label}
            </button>
          ))}
        </div>
        <h2>Name caption</h2>
        <form
          className="name"
          onSubmit={(e) => {
            e.preventDefault()
            const made = captionCue.safeParse({ type: 'name', name, role })
            if (!made.success) return setError(made.error.issues[0]!.message)
            setError('')
            choose(made.data)
            ;(document.activeElement as HTMLElement | null)?.blur()
          }}
        >
          <label>
            Name
            <input
              id="cap-name"
              maxLength={60}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label>
            Role
            <input
              id="cap-role"
              maxLength={80}
              value={role}
              onChange={(e) => setRole(e.target.value)}
            />
          </label>
          <button>Preview name</button>
        </form>
        <h2>{isDemo ? 'Output page' : 'Add to OBS'}</h2>
        {isDemo ? (
          <p>
            <a
              href={href(`/match/${setup.id}/output?background=pitch`)}
              target="_blank"
              rel="noreferrer"
            >
              Open the output in another tab
            </a>{' '}
            to see what goes to air. In the full version it has a clear background and is added to
            OBS as a browser source.
          </p>
        ) : (
          <p>
            Add a browser source, 1920 by 1080, with this address:{' '}
            <a href={output} target="_blank" rel="noreferrer">
              {new URL(output, location.href).href}
            </a>
          </p>
        )}
      </section>
    </div>
  )
}
