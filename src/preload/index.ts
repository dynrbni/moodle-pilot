import type { PracticeProgress } from '../shared/ai'
import { contextBridge, ipcRenderer } from 'electron'
import { learningChannels } from '../shared/learning'
import { diagnosticChannels } from '../shared/diagnostics'
import { syncSettingsChannels } from '../shared/sync-settings'
import { academicChannels } from '../shared/academic'
import { accountChannels } from '../shared/accounts'
import { aiChannels, appInfoChannel, windowChannels } from '../shared/desktop'
import type { DesktopApi } from '../shared/desktop'
import { platformChannels } from '../shared/platform-channels'
import type { AccessSnapshot } from '../shared/platform'

const api: DesktopApi = {
  getPlatformAccess: () => ipcRenderer.invoke(platformChannels.read),
  onPlatformAccess: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, access: AccessSnapshot) => callback(access)
    ipcRenderer.on(platformChannels.changed, listener)
    return () => ipcRenderer.removeListener(platformChannels.changed, listener)
  },
  retryPlatformAccess: () => ipcRenderer.invoke(platformChannels.retry),
  signInPlatform: (provider) => ipcRenderer.invoke(platformChannels.connect, provider),
  cancelPlatformSignIn: () => ipcRenderer.invoke(platformChannels.cancel),
  signOutPlatform: () => ipcRenderer.invoke(platformChannels.signOut),
  claimLocalWorkspace: () => ipcRenderer.invoke(platformChannels.claim),
  openPlatformUpdate: () => ipcRenderer.invoke(platformChannels.update),
  dismissAnnouncement: (id) => ipcRenderer.invoke(platformChannels.dismiss, id),
  requestPlatformAccountDeletion: () => ipcRenderer.invoke(platformChannels.deleteRequest),
  getAiPreferences: () => ipcRenderer.invoke(platformChannels.aiPreferences),
  saveAiPreferences: (input) => ipcRenderer.invoke(platformChannels.aiSave, input),
  getCloudCatalog: () => ipcRenderer.invoke(platformChannels.aiCatalog),
  runCloudPractice: (input) => ipcRenderer.invoke(platformChannels.aiRun, input),
  cancelCloudPractice: (id) => ipcRenderer.invoke(platformChannels.aiCancel, id),
  getAiConfiguration: () => ipcRenderer.invoke(aiChannels.get),
  saveAiConfiguration: (input) => ipcRenderer.invoke(aiChannels.save, input),
  resetAiConfiguration: () => ipcRenderer.invoke(aiChannels.reset),
  getAiModels: (input, force) => ipcRenderer.invoke(aiChannels.models, input, force),
  cancelAiModels: () => ipcRenderer.invoke(aiChannels.cancelModels),
  testAiConnection: (input) => ipcRenderer.invoke(aiChannels.test, input),
  runPracticeAi: (account, location, request) =>
    ipcRenderer.invoke(aiChannels.practice, account, location, request),
  explainQuizQuestion: (account, location, attemptId, slot) =>
    ipcRenderer.invoke(aiChannels.review, account, location, attemptId, slot),
  cancelPracticeAi: (request) => ipcRenderer.invoke(aiChannels.cancel, request),
  onPracticeAiProgress: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, progress: PracticeProgress) =>
      callback(progress)
    ipcRenderer.on(aiChannels.progress, listener)
    return () => ipcRenderer.removeListener(aiChannels.progress, listener)
  },

  openQuizInBrowser: (id, moduleId) => ipcRenderer.invoke(learningChannels.openQuiz, id, moduleId),
  runAssignment: (id, location, command) =>
    ipcRenderer.invoke(learningChannels.assignment, id, location, command),
  runQuiz: (id, location, command) =>
    ipcRenderer.invoke(learningChannels.quiz, id, location, command),
  getLearningActivity: (id, location) =>
    ipcRenderer.invoke(learningChannels.activity, id, location),
  setLearningCompletion: (id, location, completed) =>
    ipcRenderer.invoke(learningChannels.completion, id, location, completed),
  getLearningChapter: (id, location, fileId) =>
    ipcRenderer.invoke(learningChannels.chapter, id, location, fileId),
  prepareLearningFile: (id, location, file, request) =>
    ipcRenderer.invoke(learningChannels.prepareFile, id, location, file, request),
  readLearningFile: (id, ticket, offset, length) =>
    ipcRenderer.invoke(learningChannels.readFile, id, ticket, offset, length),
  downloadLearningFile: (id, ticket) => ipcRenderer.invoke(learningChannels.download, id, ticket),
  cancelLearningRequest: (id, request) => ipcRenderer.invoke(learningChannels.cancel, id, request),
  releaseLearningFile: (id, ticket) => ipcRenderer.invoke(learningChannels.release, id, ticket),
  getLearningCache: (id, limit) => ipcRenderer.invoke(learningChannels.cache, id, limit),
  clearLearningCache: (id) => ipcRenderer.invoke(learningChannels.clear, id),
  onLearningProgress: (callback) => {
    const listener = (_event: unknown, id: unknown, received: unknown, total: unknown) => {
      if (typeof id === 'string' && typeof received === 'number') {
        callback(id, received, typeof total === 'number' ? total : undefined)
      }
    }
    ipcRenderer.on(learningChannels.progress, listener)
    return () => ipcRenderer.removeListener(learningChannels.progress, listener)
  },
  getAppInfo: () => ipcRenderer.invoke(appInfoChannel),
  getWindowState: () => ipcRenderer.invoke(windowChannels.read),
  runWindowCommand: (command) => ipcRenderer.invoke(windowChannels.run, command),
  onWindowChange: (callback) => {
    const listener = () => callback()
    ipcRenderer.on(windowChannels.changed, listener)
    return () => ipcRenderer.removeListener(windowChannels.changed, listener)
  },
  getAccounts: () => ipcRenderer.invoke(accountChannels.list),
  signIn: (input) => ipcRenderer.invoke(accountChannels.signIn, input),
  selectAccount: (id) => ipcRenderer.invoke(accountChannels.select, id),
  checkAccount: (id) => ipcRenderer.invoke(accountChannels.check, id),
  signOut: (id) => ipcRenderer.invoke(accountChannels.signOut, id),
  removeAccount: (id) => ipcRenderer.invoke(accountChannels.remove, id),
  getAcademic: (id) => ipcRenderer.invoke(academicChannels.read, id),
  syncAcademic: (id) => ipcRenderer.invoke(academicChannels.sync, id),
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
