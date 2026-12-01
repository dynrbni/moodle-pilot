import { app, BrowserWindow } from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import windowIcon from '../renderer/public/moodlepilot.png?asset'
import { registerDesktopIpc } from './ipc/register'
import { windowChannels } from '../shared/desktop'
import { restoreWindowState, saveWindowState } from './window-state'

const rendererFile = join(__dirname, '../renderer/index.html')
const developmentUrl = app.isPackaged ? undefined : process.env.ELECTRON_RENDERER_URL
const rendererUrl = developmentUrl ?? pathToFileURL(rendererFile).href

function createMainWindow(): void {
  const { maximized, ...bounds } = restoreWindowState()
  const window = new BrowserWindow({
    ...bounds,
    show: false,
    icon: windowIcon,
    ...(process.platform === 'darwin' && {
      titleBarStyle: 'hidden',
      trafficLightPosition: { x: 16, y: 19 },
    }),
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
  function notifyWindowChange() {
    if (!window.webContents.isDestroyed()) window.webContents.send(windowChannels.changed)
  }
  window.on('enter-full-screen', notifyWindowChange)
  window.on('leave-full-screen', notifyWindowChange)
  window.webContents.on('did-navigate-in-page', notifyWindowChange)
  window.on('close', () => saveWindowState(window))
  window.loadURL(rendererUrl).catch(() => app.exit(1))
}

app.whenReady().then(() => {
  if (!app.isPackaged) app.dock?.setIcon(windowIcon)
  const synchronization = registerDesktopIpc(rendererUrl)
  createMainWindow()
  synchronization.background(true)
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
