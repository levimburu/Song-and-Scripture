import { app, BrowserWindow, dialog, ipcMain, nativeImage, net, powerSaveBlocker, protocol, screen } from 'electron'
import { readFile, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { IPC } from '../shared/ipc'
import { sanitizeStyle } from '../shared/style'
import { isLogoUrl, isMediaUrl, MEDIA_PROTOCOL } from '../shared/media'
import { createLogoStore, type LogoStore } from './logoStore'
import { createBibleStore, type BibleStore } from './bibleStore'
import { createOnlineBibles, type OnlineBibles } from './onlineBibles'
import { createMediaStore, type MediaStore } from './mediaStore'
import { DEFAULT_OUTPUT, type DisplayInfo, type MediaCommand, type MediaStatus, type OutputState } from '../shared/types'

// Must run before the app is ready so videos can stream and seek from local files.
protocol.registerSchemesAsPrivileged([
  { scheme: MEDIA_PROTOCOL, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, bypassCSP: false } }
])

let mediaStore: MediaStore
let bibleStore: BibleStore
let onlineBibles: OnlineBibles
let logoStore: LogoStore

const MAX_BIBLE_FILE_BYTES = 30 * 1024 * 1024

function decodeText(buffer: Buffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer)
  } catch {
    return new TextDecoder('windows-1252').decode(buffer)
  }
}
// The app icon: a black cross on white. icon-dark-512.png (white cross on black) is kept beside it in resources/.
function appIcon(): Electron.NativeImage {
  return nativeImage.createFromPath(join(app.getAppPath(), 'resources', 'icon-light-512.png'))
}

let operatorWindow: BrowserWindow | null = null
let outputWindow: BrowserWindow | null = null
let outputOnSecondary = false
// The operator wants the projector on. It survives a cable being pulled or a projector being switched off, so the output comes back by itself.
let wantOutput = false
let keepAwake: number | null = null
let lastState: OutputState = DEFAULT_OUTPUT

const MODES = new Set(['slide', 'black', 'logo', 'clear'])
const THEMES = new Set(['dark', 'light'])

function isOutputState(value: unknown): value is OutputState {
  if (typeof value !== 'object' || value === null) return false
  const state = value as Record<string, unknown>
  if (typeof state.mode !== 'string' || !MODES.has(state.mode)) return false
  if (typeof state.theme !== 'string' || !THEMES.has(state.theme)) return false
  if (state.alert !== null && (typeof state.alert !== 'string' || state.alert.length > 500)) return false
  if (typeof state.dim !== 'number' || state.dim < 0 || state.dim > 90) return false
  if (state.background !== null) {
    if (typeof state.background !== 'object') return false
    const bg = state.background as Record<string, unknown>
    if ((bg.kind !== 'image' && bg.kind !== 'video') || !isMediaUrl(bg.url)) return false
    if (bg.clip !== undefined && typeof bg.clip !== 'boolean') return false
  }
  if (state.logo !== undefined && state.logo !== null && !isLogoUrl(state.logo)) return false
  if (state.slide !== null) {
    if (typeof state.slide !== 'object') return false
    const slide = state.slide as Record<string, unknown>
    if (!Array.isArray(slide.lines) || !slide.lines.every((line) => typeof line === 'string')) return false
  }
  return true
}

function webPreferences(): Electron.WebPreferences {
  return {
    preload: join(__dirname, '../preload/index.js'),
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    // The projector window has nobody clicking in it, so videos with sound must be allowed to start by themselves.
    autoplayPolicy: 'no-user-gesture-required'
  }
}

function loadPage(window: BrowserWindow, page: string): void {
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (!app.isPackaged && devUrl) {
    void window.loadURL(`${devUrl}/${page}`)
  } else {
    void window.loadFile(join(__dirname, `../renderer/${page}`))
  }
}

function lockNavigation(window: BrowserWindow): void {
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
}

function findSecondaryDisplay(): Electron.Display | null {
  if (!operatorWindow) return null
  const current = screen.getDisplayMatching(operatorWindow.getBounds())
  return screen.getAllDisplays().find((display) => display.id !== current.id) ?? null
}

function displayInfo(): DisplayInfo {
  return {
    count: screen.getAllDisplays().length,
    outputOpen: outputWindow !== null,
    outputOnSecondary
  }
}

function broadcastDisplayInfo(): void {
  if (operatorWindow && !operatorWindow.isDestroyed()) {
    operatorWindow.webContents.send(IPC.displayInfo, displayInfo())
  }
}

// A small window with the logo while the app loads, so the church sees something at once, as other desktop programs do.
const SPLASH_MIN_MS = 1800
let splash: BrowserWindow | null = null
let splashShownAt = 0

function showSplash(): void {
  splash = new BrowserWindow({
    width: 880,
    height: 500,
    frame: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    center: true,
    show: false,
    backgroundColor: '#0A0A0A',
    icon: appIcon(),
    title: 'Song and Scripture',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
  })
  splash.once('ready-to-show', () => {
    splashShownAt = Date.now()
    splash?.show()
  })
  splash.on('closed', () => {
    splash = null
  })
  void splash.loadFile(join(app.getAppPath(), 'resources', 'splash.html'))
}

function closeSplash(): void {
  if (splash && !splash.isDestroyed()) splash.close()
}

/** Shows the main window once the splash has been up long enough to be seen. */
function revealOperator(): void {
  const wait = splash ? Math.max(0, SPLASH_MIN_MS - (Date.now() - splashShownAt)) : 0
  setTimeout(() => {
    if (operatorWindow && !operatorWindow.isDestroyed()) operatorWindow.show()
    closeSplash()
  }, wait)
}

function createOperatorWindow(): void {
  operatorWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1100,
    minHeight: 700,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#0A0A0A',
    icon: appIcon(),
    title: 'Song and Scripture',
    webPreferences: webPreferences()
  })
  lockNavigation(operatorWindow)
  // Say why in the terminal when the window ends up blank.
  operatorWindow.webContents.on('did-fail-load', (_event, code, description, url) => console.error(`[window] failed to load ${url}: ${description} (${code})`))
  operatorWindow.webContents.on('render-process-gone', (_event, details) => console.error(`[window] renderer stopped: ${details.reason}`))
  operatorWindow.webContents.on('console-message', (event) => {
    if (event.level === 'error') console.error(`[window] ${event.message}`)
  })
  operatorWindow.once('ready-to-show', revealOperator)
  // If the main window never gets ready, do not leave the splash hanging.
  setTimeout(closeSplash, 15000)
  operatorWindow.on('closed', () => {
    operatorWindow = null
    outputWindow?.close()
  })
  loadPage(operatorWindow, 'index.html')
}

function openOutput(): void {
  if (outputWindow) return
  const secondary = findSecondaryDisplay()
  outputOnSecondary = secondary !== null

  const options: Electron.BrowserWindowConstructorOptions = {
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#000000',
    icon: appIcon(),
    title: 'Song and Scripture output',
    webPreferences: webPreferences()
  }

  if (secondary) {
    Object.assign(options, {
      x: secondary.bounds.x,
      y: secondary.bounds.y,
      width: secondary.bounds.width,
      height: secondary.bounds.height,
      frame: false
    })
  } else {
    Object.assign(options, { width: 960, height: 540, useContentSize: true })
  }

  const window = new BrowserWindow(options)
  outputWindow = window
  lockNavigation(window)

  window.once('ready-to-show', () => {
    if (secondary) {
      // Mixed display scaling (for example a 125% laptop with a 100% projector) can put a new window slightly off, so set the bounds again.
      window.setBounds(secondary.bounds)
      window.setFullScreen(true)
    }
    window.showInactive()
    // Keep the keyboard on the operator screen: Down arrow, Ctrl+C and the rest only work there.
    if (secondary) operatorWindow?.focus()
  })
  window.on('focus', () => {
    if (outputOnSecondary && operatorWindow && !operatorWindow.isDestroyed()) operatorWindow.focus()
  })
  // The laptop must not dim or sleep in the middle of a service.
  if (keepAwake === null) keepAwake = powerSaveBlocker.start('prevent-display-sleep')
  window.webContents.on('did-finish-load', () => {
    window.webContents.send(IPC.outputState, lastState)
  })
  window.on('closed', () => {
    outputWindow = null
    outputOnSecondary = false
    if (keepAwake !== null) {
      powerSaveBlocker.stop(keepAwake)
      keepAwake = null
    }
    broadcastDisplayInfo()
  })

  loadPage(window, 'output.html')
  broadcastDisplayInfo()
}

const COMMANDS = new Set(['toggle', 'play', 'pause', 'restart', 'seek', 'skip', 'volume', 'mute'])

function isMediaCommand(value: unknown): value is MediaCommand {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  if (typeof v.action !== 'string' || !COMMANDS.has(v.action)) return false
  if (v.action === 'seek') return typeof v.time === 'number' && Number.isFinite(v.time)
  if (v.action === 'skip') return typeof v.delta === 'number' && Number.isFinite(v.delta)
  if (v.action === 'volume') return typeof v.value === 'number' && Number.isFinite(v.value)
  if (v.action === 'mute') return typeof v.muted === 'boolean'
  return true
}

function isMediaStatus(value: unknown): value is MediaStatus {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  return (
    typeof v.active === 'boolean' &&
    typeof v.playing === 'boolean' &&
    typeof v.ended === 'boolean' &&
    typeof v.muted === 'boolean' &&
    ['time', 'duration', 'volume'].every((key) => typeof v[key] === 'number' && Number.isFinite(v[key]))
  )
}

function registerIpc(): void {
  // Play, pause, seek and volume go from the operator window to the projector; the video's position comes back.
  ipcMain.on(IPC.mediaControl, (_event, command: unknown) => {
    if (!isMediaCommand(command)) return
    // With no projector window open, the operator's own Live pane is the player.
    const target = outputWindow && !outputWindow.isDestroyed() ? outputWindow : operatorWindow
    if (target && !target.isDestroyed()) target.webContents.send(IPC.mediaControl, command)
  })
  ipcMain.on(IPC.mediaStatus, (_event, status: unknown) => {
    if (isMediaStatus(status) && operatorWindow && !operatorWindow.isDestroyed()) operatorWindow.webContents.send(IPC.mediaStatus, status)
  })

  ipcMain.on(IPC.setOutput, (_event, state: unknown) => {
    if (!isOutputState(state)) return
    const clean: OutputState = { ...state, style: sanitizeStyle((state as { style?: unknown }).style) }
    lastState = clean
    if (outputWindow && !outputWindow.isDestroyed()) {
      outputWindow.webContents.send(IPC.outputState, clean)
    }
  })

  ipcMain.on(IPC.requestOutputState, (event) => {
    event.sender.send(IPC.outputState, lastState)
  })

  ipcMain.handle(IPC.listMedia, () => mediaStore.list())

  ipcMain.handle(IPC.addMedia, async () => {
    const options: Electron.OpenDialogOptions = {
      title: 'Add photos and videos',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Photos and videos', extensions: ['jpg', 'jpeg', 'png', 'webp', 'mp4', 'webm', 'm4v'] }]
    }
    const result = operatorWindow ? await dialog.showOpenDialog(operatorWindow, options) : await dialog.showOpenDialog(options)
    if (result.canceled) return mediaStore.list()
    return mediaStore.add(result.filePaths)
  })

  ipcMain.handle(IPC.removeMedia, (_event, id: unknown) => {
    return typeof id === 'string' ? mediaStore.remove(id) : mediaStore.list()
  })

  ipcMain.handle(IPC.getLogo, () => logoStore.get())
  ipcMain.handle(IPC.pickLogo, async () => {
    const options: Electron.OpenDialogOptions = {
      title: 'Choose your logo',
      properties: ['openFile'],
      filters: [{ name: 'Pictures', extensions: ['png', 'jpg', 'jpeg', 'webp'] }]
    }
    const result = operatorWindow ? await dialog.showOpenDialog(operatorWindow, options) : await dialog.showOpenDialog(options)
    const path = result.filePaths[0]
    if (result.canceled || !path) return logoStore.get()
    return logoStore.set(path)
  })
  ipcMain.handle(IPC.removeLogo, async () => {
    await logoStore.remove()
    return null
  })

  ipcMain.handle(IPC.pickBibleFile, async () => {
    const options: Electron.OpenDialogOptions = {
      title: 'Choose a Bible file',
      properties: ['openFile'],
      filters: [{ name: 'Bible files', extensions: ['txt', 'csv', 'tsv', 'json'] }]
    }
    const result = operatorWindow ? await dialog.showOpenDialog(operatorWindow, options) : await dialog.showOpenDialog(options)
    const path = result.filePaths[0]
    if (result.canceled || !path) return null
    try {
      if ((await stat(path)).size > MAX_BIBLE_FILE_BYTES) return null
      return { fileName: basename(path), text: decodeText(await readFile(path)) }
    } catch {
      return null
    }
  })

  ipcMain.handle(IPC.onlineChapter, (_event, version: unknown, book: unknown, chapter: unknown) => onlineBibles.chapter(version, book, chapter))
  ipcMain.handle(IPC.listBibles, () => bibleStore.list())
  ipcMain.handle(IPC.saveBible, (_event, bible: unknown) => bibleStore.save(bible))
  ipcMain.handle(IPC.removeBible, (_event, version: unknown) => {
    return typeof version === 'string' ? bibleStore.remove(version) : undefined
  })

  ipcMain.handle(IPC.getDisplayInfo, () => displayInfo())

  ipcMain.handle(IPC.toggleOutput, () => {
    if (outputWindow) {
      wantOutput = false
      outputWindow.close()
      return { ...displayInfo(), outputOpen: false, outputOnSecondary: false }
    }
    wantOutput = true
    openOutput()
    return displayInfo()
  })
}

function registerScreenEvents(): void {
  screen.on('display-added', () => {
    broadcastDisplayInfo()
    if (!wantOutput || !findSecondaryDisplay()) return
    if (!outputWindow) {
      // The projector came back (or was plugged in late): put the output on it.
      openOutput()
    } else if (!outputOnSecondary) {
      // The output was in a small window because there was no second screen. Move it to the projector.
      outputWindow.once('closed', () => {
        if (wantOutput && !outputWindow) openOutput()
      })
      outputWindow.close()
    }
  })
  screen.on('display-removed', () => {
    // Cable pulled or projector off: close the output window, but remember that the operator wants it, so it returns with the screen.
    if (outputWindow && outputOnSecondary && findSecondaryDisplay() === null) {
      outputWindow.close()
    }
    broadcastDisplayInfo()
  })
}

function registerMediaProtocol(): void {
  protocol.handle(MEDIA_PROTOCOL, (request) => {
    // Only files inside our own media folder are served; basename blocks ../ tricks.
    const url = new URL(request.url)
    const name = basename(decodeURIComponent(url.pathname))
    const folder = url.hostname === 'logo' ? logoStore.dir : mediaStore.dir
    const file = pathToFileURL(join(folder, name)).toString()
    return net.fetch(file, { headers: request.headers, bypassCustomProtocolHandlers: true })
  })
}

// Blank window on some Windows laptops: a damaged cache or a graphics driver that cannot draw the window.
// The cache lives in a temporary folder (nothing in it is worth keeping), and software drawing can be forced
// with the environment variable SAS_NO_GPU=1 or the argument --no-gpu. If the graphics process crashes, we restart that way by ourselves.
const forceSoftware = process.env['SAS_NO_GPU'] === '1' || process.argv.includes('--no-gpu')
if (forceSoftware) app.disableHardwareAcceleration()
app.commandLine.appendSwitch('disk-cache-dir', join(app.getPath('temp'), 'song-and-scripture-cache'))
app.commandLine.appendSwitch('disable-gpu-shader-disk-cache')

app.on('child-process-gone', (_event, details) => {
  if (details.type === 'GPU' && !forceSoftware && details.reason !== 'clean-exit') {
    console.error(`[app] graphics process stopped (${details.reason}); restarting with software drawing`)
    app.relaunch({ args: process.argv.slice(1).concat('--no-gpu') })
    app.exit(0)
  }
})

// Only one copy may run: two copies fight over the same cache and saved data (the "disk_cache" errors), and the second one would also grab the projector.
const isFirstInstance = app.requestSingleInstanceLock()
if (!isFirstInstance) app.quit()

app.on('second-instance', () => {
  if (!operatorWindow || operatorWindow.isDestroyed()) return
  if (operatorWindow.isMinimized()) operatorWindow.restore()
  operatorWindow.focus()
})

void app.whenReady().then(() => {
  if (!isFirstInstance) return
  mediaStore = createMediaStore(join(app.getPath('userData'), 'media'))
  logoStore = createLogoStore(join(app.getPath('userData'), 'logo'))
  bibleStore = createBibleStore(join(app.getPath('userData'), 'bibles'))
  onlineBibles = createOnlineBibles({ dir: join(app.getPath('userData'), 'online-bibles'), proxy: process.env.SAS_BIBLE_PROXY || undefined })
  if (process.platform === 'darwin') app.dock?.setIcon(appIcon())
  registerMediaProtocol()
  registerIpc()
  registerScreenEvents()
  createOperatorWindow()
  showSplash()
  // A projector already plugged in at start: open the output on it without a click.
  if (findSecondaryDisplay() !== null) {
    wantOutput = true
    openOutput()
  }
})

app.on('window-all-closed', () => {
  app.quit()
})
