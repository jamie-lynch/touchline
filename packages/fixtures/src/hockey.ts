import type { MatchSetup } from '@touchline/core'
import { ball, card, kick, MatchScript, score, sheet, sub, tally } from './script.ts'

export const hockeySetup: MatchSetup = {
  id: 'har-nor-hockey',
  sport: 'hockey',
  teams: {
    home: sheet(
      'Harbour',
      'HAR',
      '#b3122b',
      11,
      // prettier-ignore
      ['Alder', 'Bryn', 'Corbet', 'Devlin', 'Esk', 'Fallow', 'Gale', 'Harte', 'Inch', 'Jory', 'Keane', 'Lorne', 'Mabey', 'Nairn', 'Oram', 'Peel'],
    ),
    away: sheet(
      'Northgate',
      'NOR',
      '#1c4fa3',
      11,
      // prettier-ignore
      ['Quayle', 'Rusk', 'Selby', 'Thorne', 'Udall', 'Vance', 'Wyatt', 'Yarrow', 'Zeller', 'Amory', 'Bligh', 'Crane', 'Dyer', 'Easton', 'Fenby', 'Gower'],
    ),
  },
}

/** 2-2, Harbour winning the shoot-out 3-2. Covers four quarters, a player going back on and every length of suspension. */
export const hockeyEvents = new MatchScript(hockeySetup, '2027-03-06T13:00:00.000Z')
  .start('q1')
  .at('0:00', ball('home'))
  .at('3:00', tally('home', 'circleEntry'))
  .at('5:30', tally('home', 'corner'))
  .at('5:45', score('home', 'cornerGoal', 10), { type: 'highlight' })
  .at('9:00', card('away', 'green', 6))
  .end('15:00')
  .wait(2 * 60)
  .start('q2')
  .at('15:00', ball('away'))
  .at('20:10', score('away', 'goal', 9))
  .at('21:00', sub('home', 7, 12))
  .at('26:00', sub('home', 12, 7))
  .at('28:00', card('home', 'yellow', 4))
  .end('30:00')
  .wait(10 * 60)
  .start('q3')
  .at('30:00', ball('home'))
  .at('36:00', tally('away', 'corner'))
  .at('36:12', tally('away', 'shotOnTarget'), tally('home', 'save'))
  .stoppage('40:30', 45)
  .at('41:00', score('away', 'strokeGoal', 9))
  .end('45:00')
  .wait(2 * 60)
  .start('q4')
  .at('45:00', ball('home'))
  .at('50:00', card('away', 'longYellow', 6))
  .at('58:20', score('home', 'goal', 11), { type: 'highlight', note: 'Late equaliser' })
  .end('60:00')
  .wait(5 * 60)
  .start('shootout')
  .at('60:00', kick('home', 10, true))
  .wait(30)
  .at('60:00', kick('away', 9, true))
  .wait(30)
  .at('60:00', kick('home', 11, false))
  .wait(30)
  .at('60:00', kick('away', 8, true))
  .wait(30)
  .at('60:00', kick('home', 7, true))
  .wait(30)
  .at('60:00', kick('away', 10, false))
  .wait(30)
  .at('60:00', kick('home', 8, true))
  .wait(30)
  .at('60:00', kick('away', 7, false))
  .wait(30)
  .at('60:00', kick('home', 9, false))
  .wait(30)
  .at('60:00', kick('away', 5, false))
  .at('60:00', { type: 'fullTime' }).events
