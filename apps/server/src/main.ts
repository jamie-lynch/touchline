import { existsSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { buildApp } from './app.ts'

const root = resolve(import.meta.dirname, '../../..')
const database = resolve(process.env.DATABASE ?? `${root}/data/touchline.db`)
const webRoot = resolve(root, 'apps/web/dist')
mkdirSync(dirname(database), { recursive: true })

const app = await buildApp({
  database,
  webRoot: existsSync(webRoot) ? webRoot : undefined,
  renderer: process.env.RENDERER_URL,
  exportFolder: resolve(dirname(database), 'exports'),
  claude: process.env.ANTHROPIC_API_KEY
    ? { apiKey: process.env.ANTHROPIC_API_KEY, baseURL: process.env.ANTHROPIC_BASE_URL }
    : undefined,
  logger: process.env.LOG === '1',
})
const address = await app.listen({
  host: process.env.HOST ?? '127.0.0.1',
  port: Number(process.env.PORT ?? 8080),
})
console.log(`Touchline is running at ${address}`)

for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.once(signal, () => void app.close().then(() => process.exit(0)))
