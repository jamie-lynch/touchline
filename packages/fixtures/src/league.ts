import type { MatchSetup } from '@touchline/core'
import { ball, card, MatchScript, score, sheet, sub, tally } from './script.ts'

export const leagueSetup: MatchSetup = {
  id: 'har-nor-league',
  sport: 'league',
  teams: {
    home: sheet(
      'Harbour',
      'HAR',
      '#b3122b',
      13,
      // prettier-ignore
      ['Marsh', 'Quill', 'Dunmore', 'Sorrel', 'Tapp', 'Verity', 'Lomax', 'Brook', 'Eccles', 'Garnett', 'Holt', 'Ives', 'Jessop', 'Kemble', 'Nunn', 'Orton', 'Pryce'],
    ),
    away: sheet(
      'Northgate',
      'NOR',
      '#1c4fa3',
      13,
      // prettier-ignore
      ['Abbot', 'Birch', 'Cade', 'Denby', 'Elwood', 'Frayne', 'Gorton', 'Hale', 'Ingham', 'Jarrow', 'Kitson', 'Lister', 'Mundy', 'Naylor', 'Oakes', 'Penn', 'Royle'],
    ),
  },
}

/** 15-13 to Harbour in golden point. Covers a penalty try, a sin bin over half-time and a returning interchange. */
export const leagueEvents = new MatchScript(leagueSetup, '2027-02-13T17:30:00.000Z')
  .start('first')
  .at('0:00', ball('home'))
  .at('4:10', tally('home', 'setCompleted'))
  .at('6:30', score('home', 'try', 2), { type: 'highlight' })
  .at('7:40', score('home', 'conversion', 7))
  .at('12:00', ball('away'), tally('home', 'tackle'))
  .at('15:20', score('away', 'penaltyGoal', 6))
  .at('22:00', sub('home', 8, 14))
  .at('25:00', tally('away', 'lineBreak'))
  .at('25:08', score('away', 'try', 5))
  .at('35:00', tally('home', 'penaltyConceded'), card('home', 'yellow', 11))
  .at('38:50', score('away', 'dropGoal', 7))
  .end('40:20')
  .wait(10 * 60)
  .start('second')
  .at('40:00', ball('away'))
  .at('52:00', score('home', 'penaltyTry'), { type: 'highlight' })
  .at('52:50', score('home', 'conversion', 7))
  .at('60:00', score('away', 'try', 3))
  .at('60:30', ball('home'))
  .at('61:00', score('away', 'conversion', 6))
  .at('66:00', tally('away', 'error'))
  .at('70:00', sub('home', 14, 8))
  .at('77:30', score('home', 'dropGoal', 7))
  .end('80:05')
  .wait(2 * 60)
  .start('extraFirst')
  .at('80:00', ball('home'))
  .at('83:12', score('home', 'longDropGoal', 7), { type: 'highlight', note: 'Winning kick' })
  .end('83:12')
  .at('83:12', { type: 'fullTime' }).events
