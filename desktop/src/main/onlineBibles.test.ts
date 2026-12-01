import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createOnlineBibles } from './onlineBibles'

const DAY = 24 * 60 * 60 * 1000
let dir: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'sas-online-'))
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

function fakeFetch(log: string[], opts: { down?: boolean } = {}): typeof fetch {
  return (async (input: string | URL) => {
    const url = String(input)
    log.push(url)
    if (opts.down) throw new Error('offline')
    if (url.startsWith('https://fums.api.bible/')) return new Response('', { status: 200 })
    return new Response(JSON.stringify({ content: '[1] First.  [2] Second.', copyright: 'NIV (c) Biblica', fumsToken: 'tok123' }), { status: 200 })
  }) as typeof fetch
}

describe('online Bibles on disk', () => {
  it('fetches a chapter once, saves it, then serves it with no network', async () => {
    const log: string[] = []
    let now = 1_000
    const online = createOnlineBibles({ dir, fetchFn: fakeFetch(log), now: () => now, proxy: 'https://proxy.test/api/bible' })
    const first = await online.chapter('NIV', 'John', 3)
    expect(first).toMatchObject({ ok: true, stale: false, data: { verses: ['First.', 'Second.'], copyright: 'NIV (c) Biblica' } })
    expect(log[0]).toContain('bible=78a9f6124f344018-01')
    expect(log[0]).toContain('chapter=JHN.3')

    const offline = createOnlineBibles({ dir, fetchFn: fakeFetch([], { down: true }), now: () => (now += DAY) })
    expect(await offline.chapter('NIV', 'John', 3)).toMatchObject({ ok: true, stale: false })
  })

  it('reports usage to api.bible without any personal details', async () => {
    const log: string[] = []
    const online = createOnlineBibles({ dir, fetchFn: fakeFetch(log), proxy: 'https://proxy.test/api/bible' })
    await online.chapter('NKJV', 'Genesis', 1)
    await new Promise((r) => setTimeout(r, 20))
    const fums = log.find((u) => u.startsWith('https://fums.api.bible/f3'))
    expect(fums).toContain('t=tok123')
    expect(fums).toContain('dId=')
    expect(fums).toContain('sId=')
    expect(fums).not.toContain('uId=')
  })

  it('keeps showing an expired saved chapter while offline, and refreshes it when online', async () => {
    let now = 0
    const log: string[] = []
    await createOnlineBibles({ dir, fetchFn: fakeFetch([]), now: () => now, proxy: 'https://p.test/a' }).chapter('NIV', 'John', 3)
    now = 40 * DAY
    const down = await createOnlineBibles({ dir, fetchFn: fakeFetch([], { down: true }), now: () => now }).chapter('NIV', 'John', 3)
    expect(down).toMatchObject({ ok: true, stale: true })
    const up = await createOnlineBibles({ dir, fetchFn: fakeFetch(log), now: () => now, proxy: 'https://p.test/a' }).chapter('NIV', 'John', 3)
    expect(up).toMatchObject({ ok: true, stale: false })
    expect(log.some((u) => u.includes('chapter=JHN.3'))).toBe(true)
  })

  it('says offline when nothing is saved and there is no internet', async () => {
    const online = createOnlineBibles({ dir, fetchFn: fakeFetch([], { down: true }) })
    expect(await online.chapter('NIV', 'John', 3)).toEqual({ ok: false, error: 'offline' })
  })

  it('refuses versions, books and chapters it does not know', async () => {
    const log: string[] = []
    const online = createOnlineBibles({ dir, fetchFn: fakeFetch(log) })
    expect(await online.chapter('ESV', 'John', 3)).toEqual({ ok: false, error: 'unavailable' })
    expect(await online.chapter('NIV', '../etc', 1)).toEqual({ ok: false, error: 'unavailable' })
    expect(await online.chapter('NIV', 'John', 0)).toEqual({ ok: false, error: 'unavailable' })
    expect(await online.chapter('NIV', 'John', '3')).toEqual({ ok: false, error: 'unavailable' })
    expect(log).toHaveLength(0)
  })
})
