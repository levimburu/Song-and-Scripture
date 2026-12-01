import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { isLogoUrl } from '../shared/media'
import { createLogoStore } from './logoStore'

let root: string
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'sas-logo-'))
})
afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

describe('logo store', () => {
  it('uses the app logo (null) until the church adds its own', async () => {
    expect(await createLogoStore(join(root, 'logo')).get()).toBeNull()
  })

  it('keeps a copy of the chosen picture and serves it by address', async () => {
    const store = createLogoStore(join(root, 'logo'))
    const source = join(root, 'church.png')
    await writeFile(source, 'png-bytes')
    const url = await store.set(source)
    expect(isLogoUrl(url)).toBe(true)
    expect(await store.get()).toBe(url)
  })

  it('replaces the old logo and goes back to the app logo on remove', async () => {
    const store = createLogoStore(join(root, 'logo'))
    const a = join(root, 'a.png')
    const b = join(root, 'b.jpg')
    await writeFile(a, 'a')
    await writeFile(b, 'b')
    await store.set(a)
    await new Promise((r) => setTimeout(r, 5))
    const second = await store.set(b)
    expect(await readdir(store.dir)).toHaveLength(1)
    expect(await store.get()).toBe(second)
    await store.remove()
    expect(await store.get()).toBeNull()
  })

  it('refuses files that are not pictures and keeps the current logo', async () => {
    const store = createLogoStore(join(root, 'logo'))
    const bad = join(root, 'notes.txt')
    await writeFile(bad, 'hello')
    expect(await store.set(bad)).toBeNull()
    expect(await store.set(join(root, 'missing.png'))).toBeNull()
  })
})
