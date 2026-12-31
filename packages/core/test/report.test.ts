import { fixtures } from '@touchline/fixtures'
import { describe, expect, it } from 'vitest'
import { checkReport, layOut, writeReport, type MatchEvent, type MatchSetup } from '../src/index.ts'

const { rugby, football } = fixtures
const found = (text: string, { setup, events } = rugby) =>
  checkReport(setup, events, text).map((d) => `${d.kind}: ${d.text}`)

describe('report from the log', () => {
  it('tells the rugby match', () => {
    const text = writeReport(rugby.setup, rugby.events)
    expect(text).toContain('# Harbour 24–19 Northgate')
    expect(text).toContain('Rugby union, 16 January 2027')
    expect(text).toContain('Harbour beat Northgate 24–19, having trailed 11–7 at half-time.')
    // The scorer was corrected from Vale to Sharp, and Cobb's try was ruled out.
    expect(text).toContain('Sharp put Northgate 8–7 ahead with a try in the 24th minute.')
    expect(text).not.toMatch(/Vale|Cobb/)
    expect(text).toContain('A penalty try put Harbour 14–11 ahead')
    expect(text).toContain(
      'Reid stretched Harbour’s lead to 24–14 with a second try in the 79th minute, converted by Okoro.',
    )
    expect(text).toContain('| Possession | 61% | 39% |')
  })

  it('tells the football match', () => {
    const text = writeReport(football.setup, football.events)
    expect(text).toContain('Harbour beat Northgate 4–3 on penalties after a 3–3 draw.')
    expect(text).toContain("An own goal by Frost put Northgate 2–1 ahead in added time (45+2').")
    expect(text).toContain('Moss was sent off for Harbour in the 79th minute after a second yellow')
    expect(text).toContain('Teale missed for Harbour, and Parr and Nash missed for Northgate.')
  })

  it('has something true to say at every point in both matches', () => {
    expect(writeReport(rugby.setup, [])).toBe('')
    for (const { setup, events } of [rugby, football])
      for (let n = 1; n <= events.length; n++) {
        const sofar = events.slice(0, n)
        const text = writeReport(setup, sofar)
        expect(text).not.toMatch(/undefined|null|NaN| {2}/)
        expect(checkReport(setup, sofar, text), `after ${n} entries`).toEqual([])
      }
  })

  it('copes with entries that have no player', () => {
    const events = rugby.events.map((e) => {
      const { player: _, ...rest } = e as MatchEvent & { player?: number }
      return rest as MatchEvent
    })
    const text = writeReport(
      rugby.setup,
      events.filter((e) => e.type !== 'amend'),
    )
    expect(text).toContain('A try, converted, put Harbour 7–0 ahead in the 10th minute.')
    expect(text).toContain('Harbour had a player sent to the sin bin in the 39th minute.')
  })

  it('keeps formatting out of names', () => {
    const setup = structuredClone(rugby.setup) as MatchSetup
    setup.teams.home.name = 'A|B *Stars*'
    const text = writeReport(setup, rugby.events)
    expect(text).toContain('| | A\\|B \\*Stars\\* | Northgate |')
    expect(checkReport(setup, rugby.events, text)).toEqual([])
  })
})

describe('fact check', () => {
  it('accepts what the log says, however it is put', () => {
    expect(
      found(
        'Harbour won 24 to 19. Northgate had been 11-7 up. Despite two yellow cards, Reid’s ' +
          'second try on 79 minutes settled it. Dunn kicked a 62nd-minute drop goal and Tanner ' +
          "scored at 80+3'.",
      ),
    ).toEqual([])
    expect(found('Harbour won 4–3 on penalties after Moss walked.', football)).toEqual([])
  })

  it('finds invented scores, minutes, figures and names', () => {
    expect(found('Harbour won 24–18.')).toEqual(['score: 24–18'])
    expect(found('Reid scored in the 77th minute.')).toEqual(['minute: 77th minute'])
    expect(found('They made 143 tackles.')).toEqual(['figure: 143'])
    expect(found('Smith scored, then Reid beat Jones-Lee and Van Dyke.')).toEqual([
      'name: Smith',
      'name: Jones-Lee',
      'name: Van Dyke',
    ])
    expect(found('It was cold at Riverside Park. Harbour didn’t mind.')).toEqual([
      'name: Riverside Park',
    ])
  })

  it('finds a player whose only score was ruled out, or who never appeared', () => {
    expect(found('Cobb scored for Harbour.')).toEqual(['name: Cobb'])
    expect(found('Winter was outstanding.')).toEqual(['name: Winter'])
  })

  it('checks a headline and list written by someone else', () => {
    const text = layOut(rugby.setup, rugby.events, {
      headline: 'Reid double sinks Northgate',
      paragraphs: ['Harbour held on.', 'Vale was superb.'],
    })
    expect(found(text)).toEqual(['name: Vale'])
  })
})
