import {
  finalSets,
  rulesOf,
  usualRules,
  type Team,
  type TennisRules,
  type TennisSetup,
} from '@touchline/core'
import { fixtures } from '@touchline/fixtures'
import { useState } from 'react'
import type { FormProps } from './Setup.tsx'

interface Form {
  players: [string, string]
  name: string
  colour: string
}
const teams = ['home', 'away'] as const
const toForm = ({ players, name, colour }: TennisSetup['teams'][Team]): Form => ({
  players: [players[0]!, players[1] ?? ''],
  name,
  colour,
})
const blank = (colour: string): Form => ({ players: ['', ''], name: '', colour })
/** Vale / Ito, from full names. */
const surnames = (players: string[]) => players.map((p) => p.split(/\s+/).at(-1)).join(' / ')

/** One or two players a side, and how long the match is. */
export function SetupTennis({ current, onFill, onSave }: FormProps<TennisSetup>) {
  const [form, setForm] = useState({
    home: current ? toForm(current.teams.home) : blank('#0f766e'),
    away: current ? toForm(current.teams.away) : blank('#b45309'),
  })
  const [doubles, setDoubles] = useState((current?.teams.home.players.length ?? 1) > 1)
  const [rules, setRules] = useState<TennisRules>(current ? rulesOf(current) : usualRules)
  const edit = (t: Team, change: Partial<Form>) =>
    setForm((f) => ({ ...f, [t]: { ...f[t], ...change } }))

  const side = (t: Team) => {
    const { players, name, colour } = form[t]
    const named = players.slice(0, doubles ? 2 : 1).map((p) => p.trim())
    return { name: name.trim() || surnames(named), colour, players: named }
  }
  return (
    <form
      id="setup"
      onSubmit={(e) => {
        e.preventDefault()
        void onSave(
          {
            sport: 'tennis',
            teams: { home: side('home'), away: side('away') },
            settings: rules,
          },
          (path, message) => {
            if (path[0] !== 'teams' || !path[1]) return message
            const missing = path[2] === 'players' || path[2] === 'name'
            const which = path[1] === 'home' ? 'First' : 'Second'
            return `${which} ${doubles ? 'pair' : 'player'}: ${missing ? (doubles ? 'Enter both names' : 'Enter a name') : message}`
          },
        )
      }}
    >
      <div className="options">
        <fieldset>
          <legend>Players</legend>
          {[false, true].map((d) => (
            <label key={String(d)} className="choice">
              <input
                type="radio"
                name="doubles"
                checked={doubles === d}
                onChange={() => setDoubles(d)}
              />
              {d ? 'Doubles' : 'Singles'}
            </label>
          ))}
        </fieldset>
        <label>
          Sets
          <select
            value={rules.bestOf}
            onChange={(e) =>
              setRules({ ...rules, bestOf: Number(e.target.value) as TennisRules['bestOf'] })
            }
          >
            <option value={1}>One set</option>
            <option value={3}>Best of three</option>
            <option value={5}>Best of five</option>
          </select>
        </label>
        <label>
          Last set
          <select
            value={rules.finalSet}
            onChange={(e) =>
              setRules({ ...rules, finalSet: e.target.value as TennisRules['finalSet'] })
            }
          >
            {Object.entries(finalSets).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="choice">
          <input
            type="checkbox"
            checked={rules.noAd}
            onChange={(e) => setRules({ ...rules, noAd: e.target.checked })}
          />
          At deuce, the next point wins
        </label>
        {!current && (
          <button
            type="button"
            onClick={() => {
              const { home, away } = fixtures.tennis.setup.teams
              setForm({ home: toForm(home), away: toForm(away) })
              setDoubles(false)
              onFill()
            }}
          >
            Fill in sample players
          </button>
        )}
      </div>
      <div className="teams">
        {teams.map((t, i) => {
          const f = form[t]
          return (
            <section key={t} style={{ borderTopColor: f.colour }}>
              <h2>
                {i ? 'Second' : 'First'} {doubles ? 'pair' : 'player'}
              </h2>
              {(doubles ? ([0, 1] as const) : ([0] as const)).map((n) => (
                <label key={n}>
                  {doubles && n ? 'Partner' : 'Full name'}
                  <input
                    id={`${t}-player-${n + 1}`}
                    maxLength={60}
                    value={f.players[n]}
                    onChange={(e) => {
                      const players: [string, string] = [...f.players]
                      players[n] = e.target.value
                      edit(t, { players })
                    }}
                  />
                </label>
              ))}
              <div className="names short">
                <label>
                  Name on screen
                  <input
                    id={`${t}-name`}
                    maxLength={40}
                    value={f.name}
                    placeholder={side(t).name || 'Surname'}
                    onChange={(e) => edit(t, { name: e.target.value })}
                  />
                </label>
                <label>
                  Colour
                  <input
                    type="color"
                    value={f.colour}
                    onChange={(e) => edit(t, { colour: e.target.value })}
                  />
                </label>
              </div>
            </section>
          )
        })}
      </div>
    </form>
  )
}
