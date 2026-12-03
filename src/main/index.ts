import { app, BrowserWindow, Menu, powerMonitor } from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import windowIcon from '../renderer/public/moodlepilot.png?asset'
import { registerDesktopIpc, registerPlatformIpc } from './ipc/register'
import { PlatformAccess } from './platform/access'
import { platformChannels } from '../shared/platform'
import type { AccessSnapshot } from '../shared/platform'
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

let access: PlatformAccess | undefined
const pendingCallbacks: string[] = []
function receiveCallback(candidate: string) {
  if (!candidate.startsWith('moodlepilot:')) return
  if (access) void access.callback(candidate).catch(() => {})
  else if (pendingCallbacks.length < 5) pendingCallbacks.push(candidate)
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.setAsDefaultProtocolClient('moodlepilot')
  app.on('open-url', (event, url) => {
    event.preventDefault()
    receiveCallback(url)
  })
  app.on('second-instance', (_event, args) => {
    for (const arg of args) receiveCallback(arg)
    const window = BrowserWindow.getAllWindows()[0]
    if (window?.isMinimized()) window.restore()
    window?.focus()
  })
  for (const arg of process.argv) receiveCallback(arg)
  void app.whenReady().then(initialize)
}

function initialize() {
  let workspace: ReturnType<typeof registerDesktopIpc> | undefined
  let workspaceDirectory: string | undefined
  let previous: AccessSnapshot['state'] = 'INITIALIZING'
  let previousAi = false
  const platform = new PlatformAccess(app.getPath('userData'), (snapshot) => {
    if (snapshot.state === 'READY') {
      const directory = platform.directory(snapshot.profile.id)
      if (!workspace || directory !== workspaceDirectory) {
        workspace?.dispose()
        workspaceDirectory = directory
        workspace = registerDesktopIpc(rendererUrl, platform, directory)
        workspace.start()
      } else if (previous !== 'READY') {
        workspace.start()
      }
      if (previousAi && !snapshot.personalAi) workspace.pauseAi()
      previousAi = snapshot.personalAi
    } else {
      if (previous === 'READY') workspace?.pause()
      if (workspace && !snapshot.signedIn && snapshot.state !== 'INITIALIZING') {
        workspace.dispose()
        workspace = undefined
        workspaceDirectory = undefined
      }
    }
    previous = snapshot.state
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.webContents.isDestroyed())
        window.webContents.send(platformChannels.changed, snapshot)
    }
  })
  access = platform
  registerPlatformIpc(rendererUrl, platform)
  powerMonitor.on('resume', () => void platform.connection())
  app.on('before-quit', () => {
    platform.close()
    workspace?.dispose()
  })
  if (!app.isPackaged) app.dock?.setIcon(windowIcon)
  createMainWindow()
  void platform.refresh()
  for (const callback of pendingCallbacks.splice(0)) receiveCallback(callback)
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow()
  })
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
