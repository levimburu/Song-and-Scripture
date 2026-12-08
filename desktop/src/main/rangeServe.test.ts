import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { contentTypeFor, parseRange, serveFile } from './rangeServe'

describe('parseRange', () => {
  it('has no range without a header', () => expect(parseRange(null, 100)).toBeNull())
  it('reads a closed range', () => expect(parseRange('bytes=10-19', 100)).toEqual({ start: 10, end: 19 }))
  it('reads an open-ended range', () => expect(parseRange('bytes=90-', 100)).toEqual({ start: 90, end: 99 }))
  it('clamps the end to the file', () => expect(parseRange('bytes=90-500', 100)).toEqual({ start: 90, end: 99 }))
  it('reads a suffix range', () => expect(parseRange('bytes=-10', 100)).toEqual({ start: 90, end: 99 }))
  it('rejects a start past the end', () => expect(parseRange('bytes=100-', 100)).toBe('bad'))
  it('ignores nonsense', () => expect(parseRange('lines=1-2', 100)).toBeNull())
})

describe('serveFile', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sas-range-'))
  const file = join(dir, 'clip.mp4')
  writeFileSync(file, Buffer.from('0123456789'))
  it('sends the whole file with no range, and says ranges are allowed', async () => {
    const res = serveFile(file, null)
    expect(res.status).toBe(200)
    expect(res.headers.get('Accept-Ranges')).toBe('bytes')
    expect(await res.text()).toBe('0123456789')
  })
  it('sends only the bytes asked for', async () => {
    const res = serveFile(file, 'bytes=3-5')
    expect(res.status).toBe(206)
    expect(res.headers.get('Content-Range')).toBe('bytes 3-5/10')
    expect(await res.text()).toBe('345')
  })
  it('answers 416 for a range outside the file and 404 for a missing file', () => {
    expect(serveFile(file, 'bytes=50-').status).toBe(416)
    expect(serveFile(join(dir, 'nope.mp4'), null).status).toBe(404)
  })
  it('knows common types', () => {
    expect(contentTypeFor('a.MP4')).toBe('video/mp4')
    expect(contentTypeFor('a.xyz')).toBe('application/octet-stream')
  })
})
