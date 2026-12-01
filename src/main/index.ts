import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { appInfoChannel } from '../shared/desktop'
import { isTrustedRenderer } from './renderer-location'
import { restoreWindowState, saveWindowState } from './window-state'

const rendererFile = join(__dirname, '../renderer/index.html')
const developmentUrl = app.isPackaged ? undefined : process.env.ELECTRON_RENDERER_URL
const rendererUrl = developmentUrl ?? pathToFileURL(rendererFile).href

function createMainWindow(): void {
  const { maximized, ...bounds } = restoreWindowState()
  const window = new BrowserWindow({
    ...bounds,
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event) => event.preventDefault())
  window.webContents.on('will-attach-webview', (event) => event.preventDefault())
  window.webContents.session.setPermissionRequestHandler((_contents, _permission, reply) =>
    reply(false),
  )
  window.webContents.session.setPermissionCheckHandler(() => false)
  window.once('ready-to-show', () => {
    if (maximized) window.maximize()
    window.show()
  })
  window.on('close', () => saveWindowState(window))
  window.loadURL(rendererUrl).catch(() => app.exit(1))
}

app.whenReady().then(() => {
  ipcMain.handle(appInfoChannel, (event, ...args: unknown[]) => {
    const frame = event.senderFrame
    if (!frame || frame.parent || !isTrustedRenderer(frame.url, rendererUrl) || args.length) {
      throw new Error('Invalid desktop request.')
    }
    return { version: app.getVersion() }
  })
  createMainWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
