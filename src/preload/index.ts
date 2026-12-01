import { contextBridge, ipcRenderer } from 'electron'
import { appInfoChannel } from '../shared/desktop'
import type { DesktopApi } from '../shared/desktop'

const api: DesktopApi = {
  getAppInfo: () => ipcRenderer.invoke(appInfoChannel),
}

contextBridge.exposeInMainWorld('moodlePilot', api)
