import { app, dialog, type BrowserWindow } from 'electron'
import electronUpdater from 'electron-updater'

/** Checks GitHub for a newer Lampstand a little after start-up, downloads it quietly, and asks before restarting. */
export function startUpdater(getWindow: () => BrowserWindow | null): void {
  // Only an installed copy updates itself: not a development run.
  if (!app.isPackaged) return
  const { autoUpdater } = electronUpdater
  autoUpdater.autoDownload = true
  // If the person never restarts, the update is applied the next time the app is closed.
  autoUpdater.autoInstallOnAppQuit = true
  // No internet, or nothing published yet: stay silent, the service must never be interrupted.
  autoUpdater.on('error', () => undefined)
  autoUpdater.on('update-downloaded', (info) => {
    const win = getWindow()
    const options = {
      type: 'info' as const,
      buttons: ['Restart later', 'Restart now'],
      defaultId: 0,
      cancelId: 0,
      title: 'Lampstand update ready',
      message: `Lampstand ${info.version} is ready.`,
      detail: 'Restart when the service is over. It also installs by itself the next time you close Lampstand.'
    }
    const pick = win && !win.isDestroyed() ? dialog.showMessageBox(win, options) : dialog.showMessageBox(options)
    void pick.then((r) => {
      if (r.response === 1) autoUpdater.quitAndInstall()
    })
  })
  // Wait for the window to settle so start-up stays quick.
  setTimeout(() => void autoUpdater.checkForUpdates().catch(() => undefined), 15000)
}
