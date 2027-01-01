import {
  DOUBLE_ZERO,
  type FoulKind,
  type MatchSetup,
  type Player,
  type Team,
} from '@touchline/core'
import { foul, MatchScript, score, sub, tally } from './script.ts'

const side = (name: string, shortName: string, colour: string, squad: [number, string][]) => ({
  name,
  shortName,
  colour,
  squad: squad.map(([number, n]): Player => ({ number, name: n })),
  starters: squad.slice(0, 5).map(([n]) => n),
})

export const basketballSetup: MatchSetup = {
  id: 'har-nor-basketball',
  sport: 'basketball',
  teams: {
    home: side('Harbour', 'HAR', '#b3122b', [
      [0, 'Carrow'],
      [4, 'Dunmore'],
      [7, 'Ellery'],
      [11, 'Fenn'],
      [23, 'Garrick'],
      [DOUBLE_ZERO, 'Hythe'],
      [9, 'Ister'],
      [14, 'Jessop'],
      [21, 'Kell'],
      [32, 'Lund'],
    ]),
    away: side('Northgate', 'NOR', '#1c4fa3', [
      [1, 'Marlow'],
      [5, 'Nevin'],
      [8, 'Orrin'],
      [13, 'Pryce'],
      [33, 'Quill'],
      [3, 'Rowan'],
      [10, 'Sable'],
      [15, 'Tarn'],
      [20, 'Umber'],
      [44, 'Vey'],
    ]),
  },
}

const scores: Record<string, string> = { 1: 'freeThrow', 2: 'twoPointer', 3: 'threePointer' }
const tallies: Record<string, string> = {
  z: 'missedFreeThrow',
  x: 'missedTwo',
  c: 'missedThree',
  e: 'offensiveRebound',
  r: 'defensiveRebound',
  a: 'assist',
  t: 'turnover',
  v: 'steal',
  b: 'block',
  o: 'timeout',
}
const fouls: Record<string, FoulKind> = {
  p: 'personal',
  u: 'disruptive',
  k: 'technical',
  l: 'minorTechnical',
  g: 'flagrant',
  n: 'bench',
}

/** Reads lines such as "3:10 h2 23", a two by Harbour's 23. "h>11 7" swaps 11 for 7. */
function play(script: MatchScript, lines: string): MatchScript {
  for (const line of lines.trim().split('\n')) {
    const [clock, ...words] = line.trim().split(' ')
    const plays = words.join(' ').split(/ (?=[ha][a-z\d>])/)
    for (const p of plays) {
      const team: Team = p[0] === 'h' ? 'home' : 'away'
      const code = p[1]!
      const [first, second] = p.slice(2).trim().split(' ').map(shirt)
      script.at(
        clock!,
        code === '>'
          ? sub(team, first!, second!)
          : scores[code]
            ? score(team, scores[code], first)
            : tallies[code]
              ? tally(team, tallies[code])
              : foul(team, fouls[code]!, first),
      )
    }
  }
  return script
}
const shirt = (text: string) =>
  text === '' ? undefined : text === '00' ? DOUBLE_ZERO : Number(text)

const script = new MatchScript(basketballSetup, '2027-02-20T19:00:00.000Z')

/**
 * Harbour 70-67 Northgate after overtime, by quarters 18-14, 11-20, 17-13, 15-14 and 9-6. Covers
 * shirts 0 and 00, a player out on five fouls, a foul during half-time, fouls carrying on into
 * overtime, and two long scoring runs.
 */
script.start('q1')
play(
  script,
  `0:22 ha h2 23
   0:45 aa a3 5
   1:05 hx he
   1:10 h2 4
   1:34 ax hr
   1:50 ha h3 0
   2:12 a2 33
   2:30 hc ar
   2:51 aa a2 13
   3:15 h2 23
   3:40 at hv
   3:48 h2 11
   4:00 hp 4
   4:20 a2 33
   4:45 hx ar
   5:02 ac hr
   5:21 ha h3 0
   5:50 aa a3 1
   6:10 ap 33
   6:30 h2 7
   6:58 ax ab hr`,
)
  // The first two-pointer by Dunmore was really Ellery's.
  .amend('7:05', (e) => e.type === 'score' && e.player === 4, { player: 7 })
play(
  script,
  `7:20 hc ar
   7:45 a2 8
   8:00 hp 11
   8:31 ht
   9:02 ax hr
   9:40 ha h2 4`,
)
  .end('10:00')
  .wait(2 * 60)
  .start('q2')
play(
  script,
  `10:00 h>11 00 h>7 9
   10:25 a2 33
   10:50 h2 00
   11:15 ac hr
   11:38 ha h2 9
   12:02 aa a3 5
   12:30 hx ar
   12:48 a2 13
   13:10 ht av
   13:18 a2 13
   13:30 ap 33 hx ar
   14:10 aa a3 5
   14:15 ho
   14:50 ha h3 0
   15:20 a2 33
   15:45 hc ar
   16:00 a>8 3 hp 23
   16:20 ax hr
   16:30 h>00 11 h>9 7
   17:00 an h1 4 h1 4
   17:30 aa a3 1
   18:05 h2 23
   18:30 ac hr ho
   19:10 hx ar
   19:45 aa a3 3`,
)
  .end('20:00')
  .wait(60)
// Counts in the third quarter, because it was given at half-time.
play(script, '20:00 hk 4')
  .wait(14 * 60)
  .start('q3')
play(
  script,
  `20:00 a>3 8
   20:25 ha h2 7
   20:50 a2 8
   21:15 ha h3 11
   21:40 ax hr
   22:00 ap 33 h2 23
   22:50 hp 7 a1 33 a1 33
   23:20 h2 0
   23:45 aa a3 5
   24:10 hc he h2 23
   24:50 a2 1
   25:00 a>13 10
   25:30 ha h3 0
   26:00 hl 7 az
   26:20 a2 10
   26:50 hx ar
   27:10 at hv h2 7
   27:40 ao
   28:00 aa a2 33
   28:20 ap 33 h1 23 hz
   28:55 ac hr
   29:30 hx hb ar`,
)
  .end('30:00')
  .wait(2 * 60)
  .start('q4')
play(
  script,
  `30:00 a>10 13
   30:30 aa a3 5
   31:00 h2 23
   31:20 ap 13
   31:45 a2 13
   32:10 hx ar
   32:35 a2 8
   33:00 ap 8 ho
   33:25 ha h3 0
   33:40 hp 4
   34:00 ax hr
   34:20 h2 7
   34:40 au 5
   35:10 ha h3 11
   35:15 ao
   36:00 ap 33 a>33 44 hc
   36:30 a2 1
   37:00 a>8 3
   37:20 h2 0
   37:45 hp 11 a1 13 az
   38:10 hc ar
   38:30 aa a3 3
   39:05 ao
   39:20 ap 1 h1 4 hz
   39:35 hp 23 a1 13 az
   39:52 h2 0`,
)
  .end('40:00')
  .wait(2 * 60)
  .start('ot1')
play(
  script,
  `40:30 h2 7
   41:00 aa a3 5
   41:40 ha h3 0
   42:10 a2 13
   42:30 ao
   42:55 hx ar
   43:10 ac hr
   43:40 ha h2 23
   44:05 ax hr
   44:30 hg 7 a1 1
   44:50 ap 13 h1 0 h1 0`,
).end('45:00')
script.at('45:00', { type: 'highlight', note: 'Comeback complete' }, { type: 'fullTime' })

export const basketballEvents = script.events
