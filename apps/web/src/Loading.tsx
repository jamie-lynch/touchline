import { go } from './router.ts'

export const Loading = () => (
  <main className="page">
    <h1>Loading match</h1>
    <p>If this takes more than a moment, check that the server is running and the link is right.</p>
    <button onClick={() => go('/')}>All matches</button>
  </main>
)
