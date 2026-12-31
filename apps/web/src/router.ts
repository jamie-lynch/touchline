import { isDemo, send } from './backend.ts'

/**
 * The address of a page. GitHub Pages only serves files that exist, so the demo puts its paths
 * after a #, which never reaches the server.
 */
export const href = (path: string): string => (isDemo ? `#${path}` : path)

/** The page being shown, such as /match/abc/operate. */
export const currentPath = (): URL =>
  isDemo ? new URL(location.hash.slice(1) || '/', location.origin) : new URL(location.href)

export function go(path: string) {
  history.pushState(null, '', href(path))
  dispatchEvent(new PopStateEvent('popstate'))
}

/** Calls the API, turning any failure into messages fit to show. */
export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await send(`/api${path}`, {
      method,
      ...(body === undefined
        ? {}
        : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    })
  } catch {
    throw new ApiError(['Can’t reach the server. Check it is running, then try again.'])
  }
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new ApiError(data?.errors ?? [`The server answered with error ${res.status}`])
  return data
}

export class ApiError extends Error {
  messages: string[]
  constructor(messages: string[]) {
    super(messages.join('. '))
    this.messages = messages
  }
}
