import { contextBridge, ipcRenderer } from 'electron'
import { diagnosticChannels } from '../shared/diagnostics'
import { syncSettingsChannels } from '../shared/sync-settings'
import { academicChannels } from '../shared/academic'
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
  getAcademic: (id) => ipcRenderer.invoke(academicChannels.read, id),
  syncAcademic: (id) => ipcRenderer.invoke(academicChannels.sync, id),
  openMoodle: (accountId, kind, id) =>
    ipcRenderer.invoke(academicChannels.open, accountId, kind, id),
  onAcademicChange: (callback) => {
    const listener = (_event: unknown, id: unknown) =>
      callback(typeof id === 'string' && /^[a-f0-9]{64}$/.test(id) ? id : undefined)
    ipcRenderer.on(academicChannels.changed, listener)
    return () => ipcRenderer.removeListener(academicChannels.changed, listener)
  },
  onNetworkReconnect: () => ipcRenderer.invoke(academicChannels.online),
  getDiagnostics: (id) => ipcRenderer.invoke(diagnosticChannels.read, id),
  runDiagnostics: (id, action) => ipcRenderer.invoke(diagnosticChannels.run, id, action),
  copyDiagnosticReport: (id) => ipcRenderer.invoke(diagnosticChannels.copy, id),
  getSyncSettings: () => ipcRenderer.invoke(syncSettingsChannels.read),
  saveSyncSettings: (settings) => ipcRenderer.invoke(syncSettingsChannels.write, settings),
  clearAcademicCache: (id) => ipcRenderer.invoke(syncSettingsChannels.clearCache, id),
}

contextBridge.exposeInMainWorld('moodlePilot', api)
