export function go(path: string) {
  history.pushState(null, '', path)
  dispatchEvent(new PopStateEvent('popstate'))
}

/** Calls the API, turning any failure into messages fit to show. */
export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api${path}`, {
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
