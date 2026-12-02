import { app, BrowserWindow, Menu } from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import windowIcon from '../renderer/public/moodlepilot.png?asset'
import { registerDesktopIpc } from './ipc/register'
import { isTrustedRenderer } from './renderer-location'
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
  window.webContents.on('context-menu', (_event, params) => {
    if (!params.isEditable && !params.selectionText) return
    const contents = window.webContents
    if (!isTrustedRenderer(contents.getURL(), rendererUrl)) return
    const location = JSON.stringify([params.x, params.y])
    void contents
      .executeJavaScriptInIsolatedWorld(1004, [
        {
          code: `Boolean(document.elementFromPoint(...${location})?.closest('[data-quiz-editing]'))`,
        },
      ])
      .then((permitted) => {
        if (permitted !== true || window.isDestroyed()) return
        const { canUndo, canRedo, canCut, canCopy, canPaste, canSelectAll } = params.editFlags
        Menu.buildFromTemplate(
          params.isEditable
            ? [
                { role: 'undo', enabled: canUndo },
                { role: 'redo', enabled: canRedo },
                { type: 'separator' },
                { role: 'cut', enabled: canCut },
                { role: 'copy', enabled: canCopy },
                { role: 'paste', enabled: canPaste },
                { role: 'selectAll', enabled: canSelectAll },
              ]
            : [{ role: 'copy', enabled: canCopy }],
        ).popup({ window, x: params.x, y: params.y })
      })
      .catch(() => {})
  })
  const allowedFullscreen = (
    contents: Electron.WebContents | null,
    permission: string,
    details: { isMainFrame: boolean; requestingUrl?: string },
  ) =>
    contents === window.webContents &&
    permission === 'fullscreen' &&
    details.isMainFrame &&
    isTrustedRenderer(details.requestingUrl ?? contents.getURL(), rendererUrl)
  window.webContents.session.setPermissionRequestHandler((contents, permission, reply, details) =>
    reply(allowedFullscreen(contents, permission, details)),
  )
  window.webContents.session.setPermissionCheckHandler((contents, permission, _origin, details) =>
    allowedFullscreen(contents, permission, details),
  )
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
