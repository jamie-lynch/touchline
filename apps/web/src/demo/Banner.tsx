import { sportNames } from '@touchline/core'
import { useState, useSyncExternalStore } from 'react'
import { go } from '../router.ts'
import { nowPlaying, play, stop, subscribe } from './autoplay.ts'
import { reset, type SportId } from './server.ts'

/** Explains the demo at the top of the match list, and gives people something to watch. */
export function Banner() {
  const playing = useSyncExternalStore(subscribe, nowPlaying)
  const [sport, setSport] = useState<SportId>('rugby')
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState('')
  const watch = (sport: SportId) =>
    play(sport).then(
      (id) => go(`/match/${id}/graphics`),
      (e: Error) => setError(e.message),
    )
  return (
    <section className="demo" aria-label="About this demo">
      <h2>Try the demo</h2>
      <p>
        Touchline logs a match as it happens, then turns the log into broadcast graphics, a clip
        list and a report. It covers rugby union and league, football, hockey, Gaelic football,
        hurling, basketball, tennis, show jumping and dressage. Watch a scripted match play itself,
        open one of the finished ones below, or set up your own.
      </p>
      <div className="buttons">
        {playing ? (
          <>
            <button className="primary" onClick={() => go(`/match/${playing.matchId}/graphics`)}>
              Watch the match being played
            </button>
            <button onClick={stop}>Stop playing</button>
          </>
        ) : (
          <>
            <label>
              Sport
              <select value={sport} onChange={(e) => setSport(e.target.value as SportId)}>
                {sportNames.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <button className="primary" onClick={() => void watch(sport)}>
              Play a match
            </button>
          </>
        )}
        {asking ? (
          <>
            <button onClick={reset}>Yes, delete my matches</button>
            <button onClick={() => setAsking(false)}>Keep them</button>
          </>
        ) : (
          <button onClick={() => setAsking(true)}>Reset demo</button>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      <p>
        Everything you enter stays in this browser. The teams and players are made up.{' '}
        <a href="https://github.com/jamie-lynch/touchline">See the code on GitHub</a>
      </p>
    </section>
  )
}
