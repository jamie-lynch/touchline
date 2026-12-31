import type { Socket } from './client.ts'
import * as demo from './demo/server.ts'

/** Set when building the public demo, where the match service runs inside the page. */
export const isDemo = import.meta.env.MODE === 'demo'

/** Sends a request to the server, or to the stand-in for it. Paths start with /api. */
export const send: (path: string, init: RequestInit) => Promise<Response> = isDemo
  ? demo.send
  : (path, init) => fetch(path, init)

export const openSocket: (path: string) => Socket = isDemo
  ? demo.openSocket
  : (path) => new WebSocket(`${location.origin.replace(/^http/, 'ws')}${path}`) as unknown as Socket
