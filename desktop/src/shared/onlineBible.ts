import { BOOK_NAMES, type BibleText } from './bible'

/** The server that holds the api.bible key. The app never sees the key itself. */
export const PROXY_URL = 'https://sas-bible-proxy.vercel.app/api/bible'

export interface OnlineBibleDef {
  version: string
  name: string
  /** The Bible's id at api.bible. */
  id: string
}

/** Licensed Bibles that are fetched chapter by chapter, then kept on this computer. */
export const ONLINE_BIBLES: readonly OnlineBibleDef[] = [
  { version: 'NIV', name: 'New International Version', id: '78a9f6124f344018-01' },
  { version: 'NKJV', name: 'New King James Version', id: '63097d2a0a2f7db3-01' }
]

export function isOnlineVersion(version: string): boolean {
  return ONLINE_BIBLES.some((b) => b.version === version)
}

/** api.bible asks that saved text is refreshed at least this often. */
export const REFRESH_DAYS = 30

export function isStale(fetchedAt: number, now: number): boolean {
  return now - fetchedAt > REFRESH_DAYS * 24 * 60 * 60 * 1000
}

// api.bible's book ids, in the same order as BOOK_NAMES.
const BOOK_IDS = [
  'GEN', 'EXO', 'LEV', 'NUM', 'DEU', 'JOS', 'JDG', 'RUT', '1SA', '2SA', '1KI', '2KI', '1CH', '2CH', 'EZR', 'NEH', 'EST', 'JOB', 'PSA', 'PRO', 'ECC',
  'SNG', 'ISA', 'JER', 'LAM', 'EZK', 'DAN', 'HOS', 'JOL', 'AMO', 'OBA', 'JON', 'MIC', 'NAM', 'HAB', 'ZEP', 'HAG', 'ZEC', 'MAL',
  'MAT', 'MRK', 'LUK', 'JHN', 'ACT', 'ROM', '1CO', '2CO', 'GAL', 'EPH', 'PHP', 'COL', '1TH', '2TH', '1TI', '2TI', 'TIT', 'PHM', 'HEB', 'JAS',
  '1PE', '2PE', '1JN', '2JN', '3JN', 'JUD', 'REV'
]

export function bookIdFor(book: string): string | null {
  const at = BOOK_NAMES.indexOf(book)
  return at >= 0 ? (BOOK_IDS[at] ?? null) : null
}

/** Turns api.bible's chapter text ("[1] In the beginning... [2] ...") into a list of verses. */
export function parseChapterText(content: string): string[] {
  const verses: string[] = []
  const parts = content.split(/\[(\d+)\]/)
  for (let i = 1; i < parts.length; i += 2) {
    const number = parseInt(parts[i], 10)
    if (!Number.isFinite(number) || number < 1 || number > 200) continue
    const text = parts[i + 1].replace(/\s+/g, ' ').trim()
    while (verses.length < number) verses.push('')
    verses[number - 1] = verses[number - 1] === '' ? text : `${verses[number - 1]} ${text}`
  }
  return verses
}

/** A Bible with every book and chapter in place but no text yet; chapters fill in as they are fetched. */
export function sparseBible(def: OnlineBibleDef, chapterCounts: Record<string, number>): BibleText {
  const books: Record<string, string[][]> = {}
  for (const name of BOOK_NAMES) {
    const count = chapterCounts[name] ?? 0
    if (count > 0) books[name] = Array.from({ length: count }, () => [])
  }
  return { version: def.version, name: def.name, books }
}

export interface ChapterData {
  verses: string[]
  copyright: string
  fetchedAt: number
}

export type ChapterResult =
  | { ok: true; data: ChapterData; stale: boolean }
  | { ok: false; error: 'offline' | 'unavailable' }
