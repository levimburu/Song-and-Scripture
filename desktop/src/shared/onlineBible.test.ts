import { describe, expect, it } from 'vitest'
import { BOOK_NAMES } from './bible'
import { ONLINE_BIBLES, bookIdFor, isStale, parseChapterText, sparseBible } from './onlineBible'

describe('online Bibles', () => {
  it('has an api.bible id for every one of the 66 books', () => {
    expect(BOOK_NAMES).toHaveLength(66)
    expect(bookIdFor('Genesis')).toBe('GEN')
    expect(bookIdFor('Psalms')).toBe('PSA')
    expect(bookIdFor('Song of Solomon')).toBe('SNG')
    expect(bookIdFor('John')).toBe('JHN')
    expect(bookIdFor('3 John')).toBe('3JN')
    expect(bookIdFor('Revelation')).toBe('REV')
    expect(new Set(BOOK_NAMES.map(bookIdFor)).size).toBe(66)
    expect(bookIdFor('Nonsense')).toBeNull()
  })

  it('parses api.bible chapter text into verses', () => {
    const text = '     [1] Now there was a Pharisee.  [2] He came to Jesus\n     [3] Jesus replied, “Very truly.”\n'
    expect(parseChapterText(text)).toEqual(['Now there was a Pharisee.', 'He came to Jesus', 'Jesus replied, “Very truly.”'])
  })

  it('keeps a gap as an empty verse and ignores text with no verse numbers', () => {
    expect(parseChapterText('[1] One [3] Three')).toEqual(['One', '', 'Three'])
    expect(parseChapterText('no numbers here')).toEqual([])
  })

  it('refreshes saved text after 30 days', () => {
    const day = 24 * 60 * 60 * 1000
    expect(isStale(0, 29 * day)).toBe(false)
    expect(isStale(0, 31 * day)).toBe(true)
  })

  it('builds a Bible with every chapter present but empty', () => {
    const bible = sparseBible(ONLINE_BIBLES[0], { Genesis: 50, John: 21, Missing: 0 })
    expect(bible.version).toBe('NIV')
    expect(bible.books.Genesis).toHaveLength(50)
    expect(bible.books.John[2]).toEqual([])
    expect(bible.books.Missing).toBeUndefined()
  })
})
