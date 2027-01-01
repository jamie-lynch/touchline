import { z } from 'zod'
import type { Contest, ContestEvent, Story } from './shape.ts'
import { shapeOf } from './shapes.ts'

/** A report someone has edited or had written. Until then it is worked out from the log. */
export const savedReport = z.strictObject({
  text: z.string().max(50_000),
  /** Last entry in the log when it was written. */
  seq: z.int().nonnegative(),
  /** Words and figures that aren't in the log, but which someone has said are right. */
  accepted: z.array(z.string().max(200)).max(500),
})
export type SavedReport = z.infer<typeof savedReport>

/** The whole report as Markdown, written from sentence templates. Empty if nothing has started. */
export function writeReport(setup: Contest, events: readonly ContestEvent[]): string {
  const story = shapeOf(setup).story(setup, events)
  return story ? layOut(setup, events, story) : ''
}

/** Puts a headline and paragraphs together with the date, scorers and stats from the log. */
export function layOut(setup: Contest, events: readonly ContestEvent[], story: Story): string {
  const shape = shapeOf(setup)
  const { lists, tables } = shape.extras(setup, shape.derive(setup, events))
  return [
    `# ${plain(story.headline)}`,
    `*${[shape.sportName(setup), longDate(events)].map(plain).join(', ')}*`,
    ...story.paragraphs.map(plain),
    ...(lists?.items.length
      ? [`## ${lists.title}`, ...lists.items.map((i) => `**${plain(i.name)}** ${plain(i.text)}.`)]
      : []),
    ...tables
      .filter((t) => t.rows.length)
      .flatMap((t) => [
        `## ${t.title}`,
        [
          `|${t.head.map((h) => (h ? ` ${cell(h)} ` : ' ')).join('|')}|`,
          `| ${t.head.map(() => '---').join(' | ')} |`,
          ...t.rows.map((r) => `| ${r.map(cell).join(' | ')} |`),
        ].join('\n'),
      ]),
  ]
    .join('\n\n')
    .concat('\n')
}

/** Names are typed by people, so nothing in them may turn into formatting. */
const plain = (text: string) => text.replace(/\s+/g, ' ').replace(/[\\*_`<[\]#]/g, '\\$&')
const cell = (text: string) => plain(text).replace(/\|/g, '\\|')

const longDate = (events: readonly ContestEvent[]) =>
  new Date(events[0]!.at).toLocaleDateString('en-GB', { dateStyle: 'long', timeZone: 'UTC' })

/**
 * Everything logged about a match, in words, for Claude to write from. The plain report is
 * included because it has already worked out the lists and totals.
 */
export const reportFacts = (setup: Contest, events: readonly ContestEvent[]): string =>
  [
    ...shapeOf(setup).facts(setup, events),
    '',
    'A plain report of the same match:',
    writeReport(setup, events),
  ].join('\n')

/** Something in a report that the log doesn't back up. */
export interface Doubt {
  /** Exactly as written, so it can be found. */
  text: string
  kind: 'score' | 'minute' | 'figure' | 'name'
}

/**
 * Finds scores, minutes, figures and names that aren't in the log. It checks that each one exists,
 * not that the sentence around it is true, so it can't replace reading the report.
 */
export function checkReport(
  setup: Contest,
  events: readonly ContestEvent[],
  text: string,
): Doubt[] {
  if (events.length === 0) return []
  const shape = shapeOf(setup)
  const known = reportFacts(setup, events)
  const found = new Map<string, Doubt & { at: number }>()
  const doubt = (kind: Doubt['kind'], what: string, at: number) => {
    if (!found.has(what)) found.set(what, { text: what, kind, at })
  }
  /** Blanks out what has been dealt with, keeping everything else where it was. */
  let rest = text.replace(/\\(.)/g, ' $1').replace(/\r/g, ' ')
  const take = (pattern: RegExp, check: (m: RegExpMatchArray) => void) => {
    rest = rest.replace(pattern, (...args) => {
      const m = args.slice(
        0,
        args.findIndex((a) => typeof a === 'number'),
      ) as RegExpMatchArray
      m.index = args.find((a) => typeof a === 'number')
      check(m)
      return ' '.repeat(m[0].length)
    })
  }

  const { scores, minutes, figures: extra } = shape.known(setup, events)
  // Either way round, because the winner's score is often said first.
  take(/(?<![\d+])(\d{1,3})(?:\s?[-–—]\s?| to )(\d{1,3})(?![\d'’])/g, (m) => {
    if (!scores.has(`${m[1]}-${m[2]}`) && !scores.has(`${m[2]}-${m[1]}`))
      doubt('score', m[0], m.index!)
  })

  take(/(\d{1,3}(?:\+\d{1,2})?)(?:['’′](?!\p{L})|(?:st|nd|rd|th)?[- ]minute\b)/gu, (m) => {
    if (!minutes.has(m[1]!)) doubt('minute', m[0], m.index!)
  })

  const figures = new Set([...(known.match(/\d+/g) ?? []), ...extra])
  take(/\d+(?:st|nd|rd|th|%)?/g, (m) => {
    if (!figures.has(String(parseInt(m[0])))) doubt('figure', m[0], m.index!)
  })

  // A squad player only counts if the log has them doing something.
  const names = new Set(words(known).map(fold))
  const isName = (w: string) => /^\p{Lu}/u.test(w)
  const pattern = /\p{L}[\p{L}\p{M}'’-]*/gu
  let run: { from: number; to: number } | null = null
  const end = () => {
    if (run) doubt('name', rest.slice(run.from, run.to), run.from)
    run = null
  }
  for (const m of rest.matchAll(pattern)) {
    const word = m[0].replace(/['’-]+$/, '')
    const base = fold(word)
    const starts = /(?:^|[.!?:|\n]["”’)*]*)[\s*#>"“‘(|-]*$/.test(rest.slice(0, m.index))
    const fine = !isName(word) || names.has(base) || (starts && openers.has(base))
    if (fine) end()
    else if (run && /^[ .]+$/.test(rest.slice(run.to, m.index)) && !starts)
      run.to = m.index + word.length
    else {
      end()
      run = { from: m.index, to: m.index + word.length }
    }
  }
  end()
  return [...found.values()].sort((a, b) => a.at - b.at).map(({ at: _, ...d }) => d)
}

const words = (text: string) => text.match(/\p{L}[\p{L}\p{M}'’-]*/gu) ?? []
const fold = (word: string) => word.toLowerCase().replace(/’/g, "'").replace(/'s?$/, '')

/** Words that often begin a sentence. Any other capital letter there might be a made-up name. */
const openers = new Set(
  `a about above across added after again against ahead all almost already also although always an
  and another any around as at away back barely because before behind being below best between beyond
  both but by chances clearly coming considering defeat defence deep despite discipline down during
  each earlier early either eight eleven even eventually every extra few final finally first five for
  four from full further given goals going great half halfway hardly having heading here his how
  however i if immediately in indeed inside instead into it its just kicking last late later leading
  less level little long many meanwhile midway moments more most much near nearly needing neither
  never next nine no nobody none nor not nothing now of off on once one only opening or other our
  out over penalties play playing points possession rather reduced restored right scores scoring
  second seven several she short shortly since six so some soon still straight such ten that the
  their then there they third this those though three through throughout time to together too
  towards trailing twelve twice two under undeterred until up victory visitors was we well were
  what whatever when where whether which while who whoever why winning with within without yet
  you he hosts home`.split(/\s+/),
)
