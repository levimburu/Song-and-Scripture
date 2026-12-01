import { copyFile, mkdir, readdir, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { LOGO_EXT, MAX_LOGO_BYTES, extensionOf, logoUrl } from '../shared/media'

export interface LogoStore {
  dir: string
  /** The church's own logo as a picture address, or null when the app's own logo is in use. */
  get(): Promise<string | null>
  /** Copies the chosen picture in. Returns the new address, or the current one if the file is refused. */
  set(path: string): Promise<string | null>
  remove(): Promise<void>
}

// Keeps one copy of the church's logo inside the app's folder, so it survives the original being moved.
export function createLogoStore(dir: string): LogoStore {
  async function files(): Promise<string[]> {
    try {
      return (await readdir(dir)).filter((n) => n.startsWith('logo-') && LOGO_EXT.has(extensionOf(n)))
    } catch {
      return []
    }
  }

  async function get(): Promise<string | null> {
    // The newest copy wins; names carry the time they were added.
    const latest = (await files()).sort().at(-1)
    return latest ? logoUrl(latest) : null
  }

  return {
    dir,
    get,
    async set(path) {
      const ext = extensionOf(path)
      if (!LOGO_EXT.has(ext)) return get()
      try {
        const info = await stat(path)
        if (!info.isFile() || info.size > MAX_LOGO_BYTES) return get()
        await mkdir(dir, { recursive: true })
        const name = `logo-${Date.now()}${ext}`
        await copyFile(path, join(dir, name))
        // Older copies are no longer needed. A new name each time keeps the screen from showing a stale picture.
        for (const old of await files()) if (old !== name) await rm(join(dir, old), { force: true })
        return logoUrl(name)
      } catch {
        return get()
      }
    },
    async remove() {
      for (const name of await files()) await rm(join(dir, name), { force: true })
    }
  }
}
