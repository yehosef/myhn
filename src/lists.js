// A list of users and domains kept by the server (follows, mutes), shared by every view.
import { reactive } from 'vue'

export function makeList(endpoint) {
  const state = reactive({ list: [], loaded: false })

  async function call(method, body) {
    const res = await fetch(endpoint, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || `Server error ${res.status}`)
    return data
  }

  const load = async () => {
    state.list = await call('GET')
    state.loaded = true
  }
  const store = {
    state,
    load,
    has: (kind, value) => state.list.some((f) => f.kind === kind && f.value === value),
    /** target: a username, a domain or a URL. Resolves to the stored { kind, value }. */
    async add(target) {
      const f = await call('POST', { target })
      await load()
      return f
    },
    async remove(kind, value) {
      await call('DELETE', { kind, value })
      await load()
    },
    key: () => state.list.map((f) => f.kind + f.value).join(),
  }
  load().catch(() => {})
  return store
}
