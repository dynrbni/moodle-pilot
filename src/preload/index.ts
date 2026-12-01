import { contextBridge, ipcRenderer } from 'electron'
import { accountChannels } from '../shared/accounts'
import { appInfoChannel } from '../shared/desktop'
import type { DesktopApi } from '../shared/desktop'

const api: DesktopApi = {
  getAppInfo: () => ipcRenderer.invoke(appInfoChannel),
  getAccounts: () => ipcRenderer.invoke(accountChannels.list),
  signIn: (input) => ipcRenderer.invoke(accountChannels.signIn, input),
  selectAccount: (id) => ipcRenderer.invoke(accountChannels.select, id),
  checkAccount: (id) => ipcRenderer.invoke(accountChannels.check, id),
  signOut: (id) => ipcRenderer.invoke(accountChannels.signOut, id),
  removeAccount: (id) => ipcRenderer.invoke(accountChannels.remove, id),
}

contextBridge.exposeInMainWorld('moodlePilot', api)
