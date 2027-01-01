import { shirt, type Team } from '@touchline/core'
import { Fragment, type CSSProperties } from 'react'
import {
  textOn,
  type BugContent,
  type CaptionContent,
  type ClockBug,
  type FullContent,
} from './content.ts'
import { reveal, type Timing } from './layer.ts'
import type { InningsBug } from './cricket.ts'
import type { RideBug } from './field.ts'
import type { RallyBug } from './tennis.ts'

export const STAGE = { width: 1920, height: 1080 }

export interface StageProps {
  bug?: { content: BugContent; timing: Timing; changed?: Partial<Record<Team, number>> }
  caption?: { content: CaptionContent; timing: Timing }
  full?: { content: FullContent; timing: Timing }
}

/**
 * Every graphic, at 1920 by 1080. Nothing here animates by itself: the same props always draw the
 * same picture, so frames can be exported one at a time.
 */
export function Stage({ bug, caption, full }: StageProps) {
  return (
    <div className="tl-stage">
      {bug && <Bug {...bug} />}
      {caption && <Caption {...caption} />}
      {full && <Full {...full} />}
    </div>
  )
}

const teams = ['home', 'away'] as const
const onColour = (colour: string): CSSProperties => ({ background: colour, color: textOn(colour) })
/** Uncovers from the left. */
const wipe = (r: number): CSSProperties => ({ clipPath: `inset(0 ${(1 - r) * 100}% 0 0)` })
const rise = (r: number, px = 40): CSSProperties => ({
  opacity: r,
  transform: `translateY(${(1 - r) * px}px)`,
})
/** Shrinks long text to fit. chars is how many fit at the full size. */
const fit = (text: string, size: number, chars: number): CSSProperties => ({
  fontSize: Math.min(size, Math.floor((size * chars) / Math.max(1, text.length))),
})

const FLASH_MS = 3000

function Bug({ content, timing, changed }: NonNullable<StageProps['bug']>) {
  if (content.kind === 'ride') return <RideBar content={content} timing={timing} />
  if (content.kind === 'innings') return <InningsBar content={content} timing={timing} />
  return content.kind === 'rally' ? (
    <RallyBoard content={content} timing={timing} />
  ) : (
    <ClockBar content={content} timing={timing} changed={changed} />
  )
}

/** Both sides, one above the other, with a column for each set. */
function RallyBoard({ content, timing }: { content: RallyBug; timing: Timing }) {
  const count = content.rows.home.sets.length
  return (
    <div className="tl-bug" style={wipe(reveal(timing))}>
      <div
        className="tl-rally"
        style={{
          gridTemplateColumns: `auto repeat(${count}, 62px) ${content.rows.home.points && '92px'}`,
        }}
      >
        {teams.map((t) => {
          const { name, colour, serving, sets, points } = content.rows[t]
          return (
            <Fragment key={t}>
              <span className="tl-who">
                <i style={{ background: colour }} />
                <b>{name}</b>
                <u className={serving ? 'tl-serving' : ''} />
              </span>
              {sets.map((s, i) => (
                <span key={i} className={s.won ? 'tl-won' : i === count - 1 ? 'tl-games' : ''}>
                  {s.games}
                  {s.tiebreak && <sup>{s.tiebreak}</sup>}
                </span>
              ))}
              {points && <span className="tl-points">{points}</span>}
            </Fragment>
          )
        })}
      </div>
      <div className="tl-notes">{content.note && <span>{content.note}</span>}</div>
    </div>
  )
}

/** The score, both batters and the bowler, with this over below. */
function InningsBar({ content, timing }: { content: InningsBug; timing: Timing }) {
  const { shortName, colour, score, overs, batters, bowler, balls, notes } = content
  return (
    <div className="tl-bug" style={wipe(reveal(timing))}>
      <div className="tl-bar">
        <span className="tl-team" style={onColour(colour)}>
          {shortName}
        </span>
        {score && <span className="tl-points">{score}</span>}
        {overs && <span className="tl-clock">{overs}</span>}
        {batters.map((b) => (
          <span key={b.name} className={b.facing ? 'tl-bat tl-facing' : 'tl-bat'}>
            {b.name} <b>{b.runs}</b> <i>{b.balls}</i>
          </span>
        ))}
        {bowler && (
          <span className="tl-bat tl-bowler">
            {bowler.name} <b>{bowler.figures}</b>
          </span>
        )}
      </div>
      <div className="tl-notes">
        {notes.map((n) => (
          <span key={n}>{n}</span>
        ))}
        {balls.length > 0 && (
          <span className="tl-over">
            {balls.map((b, i) => (
              <i key={i} className={/W/.test(b) ? 'tl-w' : /^[46]$/.test(b) ? 'tl-four' : ''}>
                {b === '.' ? '•' : b}
              </i>
            ))}
          </span>
        )}
      </div>
    </div>
  )
}

function RideBar({ content, timing }: { content: RideBug; timing: Timing }) {
  const { colour, number, name, score, clock, notes } = content
  return (
    <div className="tl-bug" style={wipe(reveal(timing))}>
      <div className="tl-bar">
        <span className="tl-ride-number" style={onColour(colour)}>
          {number}
        </span>
        <span className="tl-ride">{name}</span>
        {score && <span className="tl-points">{score}</span>}
        {clock && <span className="tl-clock">{clock}</span>}
      </div>
      <div className="tl-notes">
        {notes.map((n) => (
          <span key={n}>{n}</span>
        ))}
      </div>
    </div>
  )
}

function ClockBar({
  content,
  timing,
  changed,
}: {
  content: ClockBug
  timing: Timing
  changed: NonNullable<StageProps['bug']>['changed']
}) {
  const { home, away } = content.teams
  const score = (t: Team) => {
    const age = changed?.[t]
    return (
      <span className={age !== undefined && age < FLASH_MS ? 'tl-points tl-new' : 'tl-points'}>
        {content.teams[t].score}
      </span>
    )
  }
  return (
    <div className="tl-bug" style={wipe(reveal(timing))}>
      <div className="tl-bar">
        <span className="tl-team" style={onColour(home.colour)}>
          {home.shortName}
        </span>
        {score('home')}
        {score('away')}
        <span className="tl-team" style={onColour(away.colour)}>
          {away.shortName}
        </span>
        {(content.clock || content.phase) && (
          <span className="tl-clock">{content.clock || content.phase}</span>
        )}
        {content.added && <span className="tl-added">{content.added}</span>}
        {content.pens && content.phase !== content.pens && (
          <span className="tl-added">{content.pens}</span>
        )}
      </div>
      <div className="tl-notes">
        {teams.map((t) => {
          const { note, shortName } = content.teams[t]
          return (
            note && (
              <span key={t}>
                <b>{shortName}</b> {note}
              </span>
            )
          )
        })}
      </div>
    </div>
  )
}

function Caption({ content, timing }: NonNullable<StageProps['caption']>) {
  const top = wipe(reveal(timing))
  const under = wipe(reveal(timing, 200))
  if (content.kind === 'sub')
    return (
      <div className="tl-caption">
        <div className="tl-title" style={top}>
          <i className="tl-on">On</i>
          <b style={fit(content.on, 64, 30)}>{content.on}</b>
        </div>
        <div className="tl-title tl-second" style={under}>
          <i className="tl-off">Off</i>
          <b style={fit(content.off, 64, 30)}>{content.off}</b>
        </div>
        <div className="tl-detail" style={under}>
          <span className="tl-chip" style={{ background: content.colour }} />
          <span>{content.team}</span>
        </div>
      </div>
    )
  const event = content.kind === 'event' ? content : undefined
  return (
    <div className="tl-caption">
      <div className="tl-title" style={top}>
        {event && (
          <i style={onColour(event.colour)} className={event.number !== undefined ? '' : 'tl-thin'}>
            {event.number === undefined ? '' : shirt(event.number)}
          </i>
        )}
        <b style={fit(content.title, 72, 28)}>{content.title}</b>
      </div>
      {content.detail && (
        <div className="tl-detail" style={under}>
          {event?.card && <span className={`tl-card tl-${event.card}`} />}
          <span style={fit(content.detail, 38, 56)}>{content.detail}</span>
          {event?.result && <strong>{event.result}</strong>}
        </div>
      )}
    </div>
  )
}

function Full({ content, timing }: NonNullable<StageProps['full']>) {
  const frame = reveal(timing)
  const inner = rise(reveal(timing, 200))
  if (content.kind === 'lineup') {
    const { team, starters, bench } = content
    return (
      <div className="tl-full tl-lineup" style={wipe(frame)}>
        <header style={onColour(team.colour)}>
          <b style={fit(team.name, 84, 26)}>{team.name}</b>
        </header>
        <div className="tl-body" style={inner}>
          <ol>
            {starters.map((p) => (
              <li key={p.number}>
                <b>{shirt(p.number)}</b>
                <span style={fit(p.name, 42, 17)}>{p.name}</span>
              </li>
            ))}
          </ol>
          {bench.length > 0 && (
            <p>
              <b>Replacements</b> {bench.map((p) => `${shirt(p.number)} ${p.name}`).join(', ')}
            </p>
          )}
        </div>
      </div>
    )
  }
  if (content.kind === 'sets') {
    const { rows, phase, length } = content
    const count = rows.home.sets.length
    return (
      <div className="tl-full tl-sets" style={wipe(frame)}>
        <div style={{ gridTemplateColumns: `minmax(0, 1fr) repeat(${count}, 150px)` }}>
          {teams.map((t) => (
            <Fragment key={t}>
              <b style={onColour(rows[t].colour)}>
                <span style={fit(rows[t].name, 84, count > 3 ? 14 : 20)}>{rows[t].name}</span>
                {rows[t].won && <em>Winner</em>}
              </b>
              {rows[t].sets.map((s, i) => (
                <strong key={i} className={s.won ? 'tl-won' : ''}>
                  {s.games}
                  {s.tiebreak && <sup>{s.tiebreak}</sup>}
                </strong>
              ))}
            </Fragment>
          ))}
        </div>
        <p style={inner}>{[phase, length].filter(Boolean).join(', ')}</p>
      </div>
    )
  }
  if (content.kind === 'table') {
    const { title, phase, colour, heads, rows, empty } = content
    const width = heads.length > 2 ? 130 : 190
    const columns = `130px minmax(0, 1fr) ${heads.map(() => `minmax(${width}px, auto)`).join(' ')}`
    // A whole side batting is one row more than fits at the full size.
    const row = Math.min(64, Math.floor(640 / Math.max(1, rows.length)))
    return (
      <div className="tl-full tl-table" style={wipe(frame)}>
        <header style={onColour(colour)}>
          <b style={fit(title, 84, phase ? 22 : 30)}>{title}</b>
          {phase && <em style={fit(phase, 44, 24)}>{phase}</em>}
        </header>
        <div className="tl-body" style={inner}>
          {rows.length === 0 && <p>{empty}</p>}
          {rows.length > 0 && heads.length > 0 && (
            <div className="tl-heads" style={{ gridTemplateColumns: columns }}>
              <span />
              <span />
              {heads.map((h) => (
                <span key={h}>{h}</span>
              ))}
            </div>
          )}
          {rows.map((r, i) => (
            <div key={i} className="tl-place" style={{ gridTemplateColumns: columns, height: row }}>
              <b>{r.mark}</b>
              <span style={fit(`${r.name} ${r.detail}`, 40, 46)}>
                {r.name} <i>{r.detail}</i>
              </span>
              {r.values.map((v, j) => (
                <strong key={j}>{v}</strong>
              ))}
            </div>
          ))}
        </div>
      </div>
    )
  }
  const { home, away } = content.teams
  // Goals and points, such as 1-12, need more room than a single number.
  const wide = home.score.includes('-')
  const points = (score: string) => (wide ? fit(score, 104, 4) : {})
  return (
    <div className={`tl-full tl-${content.kind}`} style={wipe(frame)}>
      <header className={wide ? 'tl-wide' : ''}>
        <b style={{ ...onColour(home.colour), ...fit(home.name, 76, wide ? 12 : 15) }}>
          {home.name}
        </b>
        <strong style={points(home.score)}>{home.score}</strong>
        <em>{content.phase}</em>
        <strong style={points(away.score)}>{away.score}</strong>
        <b style={{ ...onColour(away.colour), ...fit(away.name, 76, wide ? 12 : 15) }}>
          {away.name}
        </b>
      </header>
      {content.kind === 'score' ? (
        <div className="tl-body" style={inner}>
          {content.pens && <p>{content.pens}</p>}
          {teams.map((t) => (
            <dl key={t}>
              {content.teams[t].scorers.map((s) => (
                <div key={s.label}>
                  <dt>{s.label}</dt>
                  {/* Wraps, so it never needs to go below a readable size. */}
                  <dd style={{ fontSize: s.names.length > 110 ? 28 : 36 }}>{together(s.names)}</dd>
                </div>
              ))}
            </dl>
          ))}
        </div>
      ) : content.kind === 'timeline' ? (
        <div className="tl-body" style={{ ...inner, ...eventSize(content.rows.length) }}>
          {content.pens && <p>{content.pens}</p>}
          {content.rows.length === 0 && <p>No scores or cards yet</p>}
          {content.rows.map((r) => (
            <div key={r.id} className={`tl-event tl-${r.team}`}>
              <span>
                {r.text}
                {r.card && <i className={`tl-card tl-${r.card}`} />}
                {r.score && <b>{r.score}</b>}
              </span>
              <em>{r.minute}</em>
            </div>
          ))}
        </div>
      ) : (
        <div className="tl-body" style={{ ...inner, ...rowSize(content.rows.length) }}>
          {content.rows.length === 0 && <p>No stats yet</p>}
          {content.rows.map((r) => (
            <div key={r.label} className="tl-row">
              <b>{r.home}</b>
              <span>{r.label}</span>
              <b>{r.away}</b>
              <i>
                <u
                  style={{
                    width: `${r.share * 100}%`,
                    background: home.colour,
                  }}
                />
                <u style={{ width: `${(1 - r.share) * 100}%`, background: away.colour }} />
              </i>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/** Keeps a player's name on the same line as what they scored. */
const together = (names: string) => names.replace(/(?<=\p{L}) (?=\d)| (?=\()/gu, '\u00a0')
/** Timeline rows are 1.55 times their text size in height, and have 610 pixels between them. */
const eventSize = (rows: number): CSSProperties => ({
  fontSize: Math.min(36, Math.floor(610 / (1.55 * Math.max(1, rows)))),
})
/** Up to eight rows at full size, then smaller so that all of them fit. */
const rowSize = (rows: number): CSSProperties => ({ fontSize: Math.min(38, (38 * 8.4) / rows) })
