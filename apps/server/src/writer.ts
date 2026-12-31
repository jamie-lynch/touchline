import Anthropic from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import { reportFacts, type MatchEvent, type MatchSetup, type Story } from '@touchline/core'
import { z } from 'zod'

const story = z.object({
  headline: z.string().describe('Under 80 characters, with no full stop'),
  paragraphs: z.array(z.string()).describe('Three to six paragraphs of plain text'),
})

const instructions = `You write short match reports for a sports broadcaster's website, in British English.

You are given everything that was logged about one match. Write a livelier report than the plain one supplied: find the story of the match, vary the sentences, and give the decisive moments more room than the rest.

The log is all you know. Leave out anything it doesn't say, such as the weather, the crowd, the venue, how a score was made, how anyone felt, or what it means for a league. Keep to its scores, minutes, spellings and names. The log doesn't say anyone's gender, so use names or "they".

Give minutes and scores as figures, such as 24–19 and the 79th minute. A list of scorers and a table of stats are added after your text, so don't repeat them as lists. If the match is still being played, say how it stands and don't suggest a result.`

/** A reason worth showing to the person who asked. */
export class WriterError extends Error {}

/** Asks Claude for a report. Only runs when someone asks, because each one costs money. */
export class Writer {
  #claude: Anthropic

  constructor(apiKey: string, baseURL?: string) {
    this.#claude = new Anthropic({
      apiKey,
      ...(baseURL && { baseURL }),
      timeout: 120_000,
      maxRetries: 1,
    })
  }

  async write(setup: MatchSetup, events: readonly MatchEvent[]): Promise<Story> {
    const facts = reportFacts(setup, events)
    try {
      const reply = await this.#claude.beta.messages.parse({
        model: 'claude-opus-5-6',
        max_tokens: 16_000,
        system: instructions,
        messages: [{ role: 'user', content: facts }],
        output_config: { effort: 'medium', format: betaZodOutputFormat(story) },
        // If a request is declined by mistake, another model answers it.
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
      })
      const written = reply.parsed_output
      if (reply.stop_reason !== 'end_turn' || !written?.paragraphs.length)
        throw new WriterError('Claude didn’t finish the report. Try again.')
      return written
    } catch (e) {
      if (e instanceof WriterError) throw e
      console.error('Report failed:', e)
      throw new WriterError(reason(e))
    }
  }
}

function reason(e: unknown): string {
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError)
    return 'Claude didn’t accept the API key. Check ANTHROPIC_API_KEY, then restart Touchline.'
  if (e instanceof Anthropic.RateLimitError)
    return 'Claude has had too many requests. Wait a minute, then try again.'
  if (e instanceof Anthropic.APIConnectionError)
    return 'Can’t reach Claude. Check the internet connection, then try again.'
  return 'Claude couldn’t write the report. Try again, or use the one written from the log.'
}
