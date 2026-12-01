import { randomBytes } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  ONLINE_BIBLES,
  PROXY_URL,
  bookIdFor,
  isStale,
  parseChapterText,
  type ChapterData,
  type ChapterResult
} from '../shared/onlineBible'

export interface OnlineBibles {
  /** Saved text when it is fresh; otherwise fetched, falling back to the saved copy when offline. */
  chapter(version: unknown, book: unknown, chapter: unknown): Promise<ChapterResult>
}

interface Options {
  dir: string
  fetchFn?: typeof fetch
  now?: () => number
  proxy?: string
}

const FUMS_URL = 'https://fums.api.bible/f3'

function isChapterData(value: unknown): value is ChapterData {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  return (
    Array.isArray(v.verses) &&
    v.verses.every((t) => typeof t === 'string') &&
    typeof v.copyright === 'string' &&
    typeof v.fetchedAt === 'number'
  )
}

// Licensed Bibles (NIV, NKJV) come from api.bible through our own server, one chapter at a time, and are
// kept on disk so they keep working offline. The saved copy is refreshed once it is 30 days old.
export function createOnlineBibles({ dir, fetchFn = fetch, now = Date.now, proxy = PROXY_URL }: Options): OnlineBibles {
  const session = randomBytes(12).toString('base64url')
  let deviceId: string | null = null

  async function device(): Promise<string> {
    if (deviceId) return deviceId
    const file = join(dir, 'device.json')
    try {
      const saved = JSON.parse(await readFile(file, 'utf8')) as { deviceId?: unknown }
      if (typeof saved.deviceId === 'string' && saved.deviceId.length > 8) return (deviceId = saved.deviceId)
    } catch {
      /* first run */
    }
    const created = randomBytes(16).toString('base64url')
    try {
      await mkdir(dir, { recursive: true })
      await writeFile(file, JSON.stringify({ deviceId: created }), 'utf8')
    } catch {
      /* an unsaved id only means a new one next time */
    }
    return (deviceId = created)
  }

  // api.bible's usage counter. Nothing personal is sent: a random device id, a random session id and the token.
  async function reportUsage(token: unknown): Promise<void> {
    if (typeof token !== 'string' || token === '') return
    try {
      const url = `${FUMS_URL}?t=${encodeURIComponent(token)}&dId=${encodeURIComponent(await device())}&sId=${encodeURIComponent(session)}`
      await fetchFn(url, { signal: AbortSignal.timeout(5000) })
    } catch {
      /* counting is best effort and must never stop a verse from showing */
    }
  }

  async function readSaved(file: string): Promise<ChapterData | null> {
    try {
      const data: unknown = JSON.parse(await readFile(file, 'utf8'))
      return isChapterData(data) ? data : null
    } catch {
      return null
    }
  }

  return {
    async chapter(version, book, chapter) {
      const def = ONLINE_BIBLES.find((b) => b.version === version)
      const bookId = typeof book === 'string' ? bookIdFor(book) : null
      if (!def || !bookId || typeof chapter !== 'number' || !Number.isInteger(chapter) || chapter < 1 || chapter > 200) {
        return { ok: false, error: 'unavailable' }
      }
      const folder = join(dir, def.version)
      const file = join(folder, `${bookId}.${chapter}.json`)
      const saved = await readSaved(file)
      if (saved && !isStale(saved.fetchedAt, now())) return { ok: true, data: saved, stale: false }

      try {
        const url = `${proxy}?action=chapter&bible=${encodeURIComponent(def.id)}&chapter=${bookId}.${chapter}`
        const response = await fetchFn(url, { signal: AbortSignal.timeout(12000) })
        if (response.status === 404) return { ok: false, error: 'unavailable' }
        if (!response.ok) throw new Error(`proxy ${response.status}`)
        const body = (await response.json()) as { content?: unknown; copyright?: unknown; fumsToken?: unknown }
        const verses = typeof body.content === 'string' ? parseChapterText(body.content) : []
        if (verses.length === 0) return { ok: false, error: 'unavailable' }
        const data: ChapterData = { verses, copyright: typeof body.copyright === 'string' ? body.copyright : '', fetchedAt: now() }
        try {
          await mkdir(folder, { recursive: true })
          const temp = `${file}.tmp`
          await writeFile(temp, JSON.stringify(data), 'utf8')
          await rename(temp, file)
        } catch {
          /* not saving only costs a fetch next time */
        }
        void reportUsage(body.fumsToken)
        return { ok: true, data, stale: false }
      } catch {
        // No internet: an older saved copy is still better than nothing.
        if (saved) return { ok: true, data: saved, stale: true }
        return { ok: false, error: 'offline' }
      }
    }
  }
}
