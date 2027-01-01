import {
  errorCosts,
  type Course,
  type DressageSetup,
  type FieldSetup,
  type JumpingSetup,
} from '@touchline/core'
import { fixtures } from '@touchline/fixtures'
import { useState } from 'react'
import type { FormProps } from './Setup.tsx'
import {
  entrantsText,
  movementsText,
  parseEntrants,
  parseFences,
  parseMovements,
} from './startlist.ts'

interface Form {
  name: string
  colour: string
  entrants: string
  fences: string
  allowed: string
  jumpOff: boolean
  offFences: string
  offAllowed: string
  againstClock: boolean
  refusals: 2 | 3
  movements: string
  collectives: string
  judges: string
  errors: DressageSetup['errors']
}
const blank: Form = {
  name: '',
  colour: '#1d4ed8',
  entrants: '',
  fences: '1-12',
  allowed: '',
  jumpOff: true,
  offFences: '',
  offAllowed: '',
  againstClock: false,
  refusals: 2,
  movements: '',
  collectives: '',
  judges: 'C',
  errors: 'senior',
}
const seconds = (c: Course | null) => (c ? String(c.allowedMs / 1000) : '')
const fromJumping = (s: JumpingSetup): Partial<Form> => ({
  fences: s.course.fences.join(' '),
  allowed: seconds(s.course),
  jumpOff: s.jumpOff !== null,
  offFences: s.jumpOff?.fences.join(' ') ?? '',
  offAllowed: seconds(s.jumpOff),
  againstClock: s.againstClock,
  refusals: s.refusals,
})
const fromDressage = (s: DressageSetup): Partial<Form> => ({
  movements: movementsText(s.movements.filter((m) => !m.collective)),
  collectives: movementsText(s.movements.filter((m) => m.collective)),
  judges: s.judges.join(' '),
  errors: s.errors,
})
const toForm = (s: FieldSetup): Form => ({
  ...blank,
  name: s.name,
  colour: s.colour,
  entrants: entrantsText(s.entrants),
  ...(s.sport === 'jumping' ? fromJumping(s) : fromDressage(s)),
})

const places: Record<string, string> = {
  course: 'Course: ',
  jumpOff: 'Jump-off: ',
  movements: 'Test: ',
  judges: 'Judges: ',
}

/** A start list, and either a course or a test. */
export function SetupField({
  current,
  sport,
  started,
  onFill,
  onSave,
}: FormProps<FieldSetup> & { sport: FieldSetup['sport'] }) {
  const [form, setForm] = useState(current ? toForm(current) : blank)
  const edit = (change: Partial<Form>) => setForm((f) => ({ ...f, ...change }))
  const pairs = parseEntrants(form.entrants)
  const course = (fences: string, allowed: string): Course => ({
    fences: parseFences(fences),
    allowedMs: Math.round(Number(allowed) * 1000) || 0,
  })
  const build = () => {
    const shared = { name: form.name, colour: form.colour, entrants: pairs }
    return sport === 'jumping'
      ? {
          sport,
          ...shared,
          course: course(form.fences, form.allowed),
          jumpOff: form.jumpOff ? course(form.offFences, form.offAllowed) : null,
          againstClock: form.againstClock,
          refusals: form.refusals,
        }
      : {
          sport,
          ...shared,
          movements: [...parseMovements(form.movements), ...parseMovements(form.collectives, true)],
          judges: form.judges
            .toUpperCase()
            .split(/[\s,]+/)
            .filter(Boolean),
          errors: form.errors,
        }
  }
  const text = (
    label: string,
    key: 'name' | 'fences' | 'allowed' | 'offFences' | 'offAllowed' | 'judges',
    more: { placeholder?: string; inputMode?: 'decimal'; disabled?: boolean } = {},
  ) => (
    <label>
      {label}
      <input
        id={`field-${key}`}
        value={form[key]}
        onChange={(e) => edit({ [key]: e.target.value })}
        {...more}
      />
    </label>
  )
  return (
    <form
      id="setup"
      onSubmit={(e) => {
        e.preventDefault()
        void onSave(build(), (path, message) => {
          const [part, at] = path
          if (part === 'entrants' && typeof at === 'number')
            return `Line ${at + 1} of the start list: ${message}`
          return `${places[String(part)] ?? ''}${message}`
        })
      }}
    >
      <div className="options">
        {text('Competition', 'name')}
        <label>
          Colour
          <input
            type="color"
            value={form.colour}
            onChange={(e) => edit({ colour: e.target.value })}
          />
        </label>
        {!current && (
          <button
            type="button"
            onClick={() => {
              setForm(toForm(fixtures[sport].setup as FieldSetup))
              onFill()
            }}
          >
            Fill in a sample competition
          </button>
        )}
      </div>
      <div className="teams field">
        <section style={{ borderTopColor: form.colour }}>
          <h2>Start list</h2>
          <label>
            One pair per line, in starting order: number, rider, horse
            <textarea
              id="field-entrants"
              rows={14}
              value={form.entrants}
              placeholder={'12 Imogen Vale, Harbour Light\n27 Tomas Reyes, Copper Kettle'}
              onChange={(e) => edit({ entrants: e.target.value })}
            />
          </label>
          <p>
            {pairs.length === 1 ? '1 pair' : `${pairs.length} pairs`}
            {started && '. Anyone already here has to stay, but can be logged as withdrawn'}
          </p>
        </section>
        {sport === 'jumping' ? (
          <section style={{ borderTopColor: form.colour }}>
            <h2>Course</h2>
            {text('Fences', 'fences', { placeholder: '1-6 7A 7B 8-12' })}
            {text('Time allowed, in seconds', 'allowed', { inputMode: 'decimal' })}
            <label>
              Eliminated at the
              <select
                value={form.refusals}
                onChange={(e) => edit({ refusals: Number(e.target.value) as 2 | 3 })}
              >
                <option value={2}>second refusal</option>
                <option value={3}>third refusal, with 8 for the second</option>
              </select>
            </label>
            <label className="choice">
              <input
                type="checkbox"
                checked={form.againstClock}
                onChange={(e) => edit({ againstClock: e.target.checked })}
              />
              Faster time places higher in the first round
            </label>
            <label className="choice">
              <input
                type="checkbox"
                checked={form.jumpOff}
                onChange={(e) => edit({ jumpOff: e.target.checked })}
              />
              Jump-off for first place
            </label>
            {form.jumpOff && (
              <>
                {text('Jump-off fences', 'offFences', { placeholder: '1 3 5 7A 7B 9 12' })}
                {text('Jump-off time allowed, in seconds', 'offAllowed', { inputMode: 'decimal' })}
              </>
            )}
          </section>
        ) : (
          <section style={{ borderTopColor: form.colour }}>
            <h2>Test</h2>
            <label>
              Movements, one per line, with x2 after any that count double
              <textarea
                id="field-movements"
                rows={10}
                value={form.movements}
                placeholder={'Enter, halt and salute\nHalf-pass left x2'}
                onChange={(e) => edit({ movements: e.target.value })}
              />
            </label>
            <label>
              Collective marks
              <textarea
                id="field-collectives"
                rows={3}
                value={form.collectives}
                placeholder={'Harmony\nRider’s position and seat x2'}
                onChange={(e) => edit({ collectives: e.target.value })}
              />
            </label>
            {text('Judges, by the letter they sit at', 'judges', { placeholder: 'E H C M B' })}
            <label>
              Errors of course cost
              <select
                value={form.errors}
                onChange={(e) => edit({ errors: e.target.value as DressageSetup['errors'] })}
              >
                {Object.entries(errorCosts).map(([k, { label }]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </section>
        )}
      </div>
    </form>
  )
}
