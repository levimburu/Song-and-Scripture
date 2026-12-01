import { useSyncExternalStore } from 'react'
import { registerBible, setCredit, type BibleText } from '../../shared/bible'
import { ONLINE_BIBLES, isOnlineVersion, sparseBible } from '../../shared/onlineBible'

// The licensed Bibles live here as "sparse" Bibles: every book and chapter is in place, but a chapter only
// has text once it has been fetched (or read from the copy saved on this computer).
const sparse = new Map<string, BibleText>()
const pending = new Map<string, Promise<LoadResult>>()
const listeners = new Set<() => void>()
let tick = 0

export type LoadResult = 'ready' | 'offline' | 'unavailable'

export function registerOnlineBibles(chapterCounts: Record<string, number>): void {
  for (const def of ONLINE_BIBLES) {
    const bible = sparseBible(def, chapterCounts)
    sparse.set(def.version, bible)
    registerBible(bible)
  }
}

export function hasChapter(version: string, book: string, chapter: number): boolean {
  const verses = sparse.get(version)?.books[book]?.[chapter - 1]
  return !isOnlineVersion(version) || (verses?.length ?? 0) > 0
}

function changed(): void {
  tick++
  for (const listener of listeners) listener()
}

/** Makes sure the chapter's text is loaded. Resolves at once for the built-in Bibles and for chapters already loaded. */
export function ensureChapter(version: string, book: string, chapter: number): Promise<LoadResult> {
  if (!isOnlineVersion(version) || hasChapter(version, book, chapter)) return Promise.resolve('ready')
  const key = `${version}|${book}|${chapter}`
  const running = pending.get(key)
  if (running) return running
  const job = window.api
    .onlineChapter(version, book, chapter)
    .then((result): LoadResult => {
      if (!result.ok) return result.error
      const bible = sparse.get(version)
      const rows = bible?.books[book]
      if (!rows) return 'unavailable'
      rows[chapter - 1] = result.data.verses
      setCredit(version, result.data.copyright)
      return 'ready'
    })
    .catch((): LoadResult => 'offline')
    .then((outcome) => {
      pending.delete(key)
      changed()
      return outcome
    })
  pending.set(key, job)
  return job
}

/** Changes whenever a chapter finishes loading, so screens that show scripture draw again. */
export function useOnlineBibleTick(): number {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => tick
  )
}

/** Loads each chapter in each licensed Bible so they can be shown with no internet. Returns how many could not be loaded. */
export async function prepareChapters(chapters: { book: string; chapter: number }[], onProgress: (done: number, total: number) => void): Promise<number> {
  const jobs = chapters.flatMap((c) => ONLINE_BIBLES.map((b) => ({ version: b.version, ...c })))
  let failed = 0
  let done = 0
  onProgress(0, jobs.length)
  for (const job of jobs) {
    if ((await ensureChapter(job.version, job.book, job.chapter)) !== 'ready') failed++
    onProgress(++done, jobs.length)
  }
  return failed
}
