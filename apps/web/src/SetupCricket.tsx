import type { CricketSetup } from '@touchline/core'
import { cricketSetup } from '@touchline/fixtures'
import { useState } from 'react'
import type { FormProps } from './Setup.tsx'
import { blank, TeamSections, toForm, toSheet } from './SetupTeams.tsx'

/** Two sides of up to eleven, and how many overs each gets. */
export function SetupCricket({ current, saved, onFill, onSave }: FormProps<CricketSetup>) {
  const [form, setForm] = useState({
    home: current ? toForm(current.teams.home) : blank('#b3122b'),
    away: current ? toForm(current.teams.away) : blank('#1c4fa3'),
  })
  const [overs, setOvers] = useState(String(current?.settings.overs ?? 20))
  const [superOver, setSuperOver] = useState(current?.settings.superOver ?? true)
  const save = () =>
    onSave(
      {
        sport: 'cricket',
        teams: { home: toSheet(form.home, 11), away: toSheet(form.away, 11) },
        settings: { overs: overs === '' ? NaN : Number(overs), superOver },
      },
      (path, message) =>
        path[0] === 'teams'
          ? `${path[1] === 'home' ? 'Home' : 'Away'} team: ${message}`
          : 'Enter how many overs each side gets, from 1 to 50',
    )
  return (
    <form
      id="setup"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <div className="options">
        <label>
          Overs a side
          <input
            type="number"
            min="1"
            max="50"
            value={overs}
            onChange={(e) => setOvers(e.target.value)}
          />
        </label>
        <label className="choice">
          <input
            type="checkbox"
            checked={superOver}
            onChange={(e) => setSuperOver(e.target.checked)}
          />
          A tie goes to a Super Over
        </label>
        {!current && (
          <button
            type="button"
            onClick={() => {
              const { home, away } = cricketSetup.teams
              setForm({ home: toForm(home), away: toForm(away) })
              onFill()
            }}
          >
            Fill in sample teams
          </button>
        )}
      </div>
      <TeamSections sport="cricket" starters={11} form={form} onForm={setForm} saved={saved} />
    </form>
  )
}
