import { createReadStream, statSync } from 'node:fs'
import { extname } from 'node:path'
import { Readable } from 'node:stream'

const TYPES: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.ogv': 'video/ogg',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml'
}

export function contentTypeFor(file: string): string {
  return TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream'
}

/** Reads a "Range: bytes=a-b" header. Returns null when there is none or it makes no sense, and 'bad' when it lies outside the file. */
export function parseRange(header: string | null, size: number): { start: number; end: number } | null | 'bad' {
  if (!header) return null
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (!m || (m[1] === '' && m[2] === '')) return null
  let start: number
  let end: number
  if (m[1] === '') {
    // "-500" means the last 500 bytes.
    const n = Number(m[2])
    if (n === 0) return 'bad'
    start = Math.max(0, size - n)
    end = size - 1
  } else {
    start = Number(m[1])
    end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1)
  }
  if (start >= size || start > end) return 'bad'
  return { start, end }
}

/** Serves a local file the way a web server does, including byte ranges, so a video can jump to any moment. */
export function serveFile(file: string, rangeHeader: string | null): Response {
  let size: number
  try {
    size = statSync(file).size
  } catch {
    return new Response('Not found', { status: 404 })
  }
  const type = contentTypeFor(file)
  const range = parseRange(rangeHeader, size)
  if (range === 'bad') {
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } })
  }
  const base = { 'Content-Type': type, 'Accept-Ranges': 'bytes' }
  if (!range) {
    const body = Readable.toWeb(createReadStream(file)) as unknown as ReadableStream
    return new Response(body, { status: 200, headers: { ...base, 'Content-Length': String(size) } })
  }
  const body = Readable.toWeb(createReadStream(file, { start: range.start, end: range.end })) as unknown as ReadableStream
  return new Response(body, {
    status: 206,
    headers: { ...base, 'Content-Length': String(range.end - range.start + 1), 'Content-Range': `bytes ${range.start}-${range.end}/${size}` }
  })
}
