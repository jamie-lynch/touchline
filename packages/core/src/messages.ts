import type { z } from 'zod'

/** What is wrong with something that was sent, in lines a person can read. */
export const zodMessages = (error: z.ZodError): string[] =>
  error.issues.map((i) => (i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message))
