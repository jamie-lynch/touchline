import type { MatchSetup } from '@touchline/core'
import { ball, card, MatchScript, score, sheet, sub, tally } from './script.ts'

export const rugbySetup: MatchSetup = {
  id: 'har-nor-rugby',
  sport: 'rugby',
  teams: {
    home: sheet(
      'Harbour',
      'HAR',
      '#b3122b',
      15,
      // prettier-ignore
      ['Tully', 'Brandt', 'Osei', 'Lowe', 'Hale', 'Quill', 'Ferris', 'Marsh', 'Ivers', 'Okoro', 'Penn', 'Sayer', 'Cobb', 'Reid', 'Winter',
       'Dale', 'Munro', 'Asher', 'Kemp', 'Rowe', 'Platt', 'Finch', 'Yates'],
    ),
    away: sheet(
      'Northgate',
      'NOR',
      '#1c4fa3',
      15,
      // prettier-ignore
      ['Garner', 'Stead', 'Mullen', 'Coyle', 'Adair', 'Pryce', 'Birch', 'Tanner', 'Webb', 'Dunn', 'Vale', 'Leary', 'Holt', 'Sharp', 'Eaves',
       'Nunn', 'Croft', 'Baines', 'Doyle', 'Hurst', 'Ames', 'Keane', 'Ruddock'],
    ),
  },
}

/** Harbour 24-19 Northgate. Covers a penalty try, a disallowed try and a sin bin across half-time. */
export const rugbyEvents = new MatchScript(rugbySetup, '2027-01-16T15:02:10.000Z')
  .start('first')
  .at('0:00', ball('home'))
  .at('3:20', tally('away', 'tackle'), tally('away', 'tackle'))
  .at('5:00', ball('away'), tally('away', 'turnoverWon'))
  .at('7:00', ball('home'), tally('home', 'lineoutWon'))
  .at('9:02', score('home', 'try', 14), ball(null))
  .at('10:11', score('home', 'conversion', 10))
  .at('11:00', ball('away'))
  .at('16:40', tally('home', 'penaltyConceded'))
  .at('17:14', score('away', 'penaltyGoal', 10))
  // Wrong scorer entered in the moment, put right a minute later.
  .at('23:42', score('away', 'try', 11), { type: 'highlight', note: 'Length of the field' })
  .amend('24:50', (e) => e.type === 'score', { player: 14 })
  .at('25:00', ball('home'))
  .stoppage('31:15', 95, sub('away', 3, 18))
  .at('38:00', card('home', 'yellow', 6), tally('home', 'penaltyConceded'), ball('away'))
  .at('39:30', score('away', 'penaltyGoal', 10))
  .end('42:00')
  .wait(12 * 60)
  .start('second')
  .at('40:00', ball('home'))
  .at('45:10', tally('home', 'scrumWon'))
  .at('52:20', score('home', 'penaltyTry'), card('away', 'yellow', 4))
  .at('54:00', sub('home', 1, 16), ball('away'))
  // Try ruled out by the video referee.
  .at('58:00', score('home', 'try', 13))
  .stoppage('58:05', 140)
  .void('58:05', (e) => e.type === 'score')
  .at('61:05', score('away', 'dropGoal', 10))
  .at('64:00', ball('home'), tally('away', 'lineoutLost'))
  .at('70:00', card('away', 'yellow', 4), tally('away', 'penaltyConceded'))
  .at('74:30', score('home', 'penaltyGoal', 10))
  .at('78:50', score('home', 'try', 14), { type: 'highlight' })
  .at('80:20', score('home', 'conversion', 10), ball('away'))
  .at('82:00', score('away', 'try', 8))
  .end('83:10')
  .at('83:10', { type: 'fullTime' }).events
