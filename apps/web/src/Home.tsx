import { sportOf } from '@touchline/core'
import type { MatchSummary } from '@touchline/service'
import { useEffect, useState } from 'react'
import { isDemo } from './backend.ts'
import { Banner } from './demo/Banner.tsx'
import { api, go } from './router.ts'

export function Home() {
  const [matches, setMatches] = useState<MatchSummary[]>()
  const [error, setError] = useState('')
  useEffect(() => {
    api<MatchSummary[]>('/matches').then(setMatches, (e: Error) => setError(e.message))
  }, [])
  return (
    <main className="page">
      <header className="title">
        <h1>Touchline</h1>
        <button className="primary" onClick={() => go('/new')}>
          New match
        </button>
      </header>
      {isDemo && <Banner />}
      {error && <p role="alert">{error}</p>}
      {matches?.length === 0 && <p>No matches yet. Set one up to start logging.</p>}
      <ul className="matches">
        {matches?.map(({ setup, createdAt, entries }) => (
          <li key={setup.id}>
            <span className="swatches">
              <i style={{ background: setup.teams.home.colour }} />
              <i style={{ background: setup.teams.away.colour }} />
            </span>
            <div>
              <h2>
                {setup.teams.home.name} v {setup.teams.away.name}
              </h2>
              <p>
                {sportOf(setup).name}, set up {new Date(createdAt).toLocaleDateString()},{' '}
                {entries === 1 ? '1 entry' : `${entries} entries`}
              </p>
            </div>
            <button onClick={() => go(`/match/${setup.id}/setup`)}>Edit teams</button>
            <button onClick={() => go(`/match/${setup.id}/graphics`)}>Graphics</button>
            <button onClick={() => go(`/match/${setup.id}/review`)}>Review</button>
            <button className="primary" onClick={() => go(`/match/${setup.id}/operate`)}>
              Operate
            </button>
          </li>
        ))}
      </ul>
    </main>
  )
}
