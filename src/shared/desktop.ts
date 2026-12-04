import type {
  AiConfiguration,
  AiCatalog,
  AiResult,
  AiSettingsInput,
  PracticeProgress,
  PracticeRequest,
  PracticeRunResult,
} from './ai'
import type { AssignmentCommand, AssignmentResult } from './assignment-workspace'
import type { QuizCommand, QuizResult } from './quiz-workspace'
import type { ActivityLocation, LearningApi } from './learning'
import type { DiagnosticAction, DiagnosticResult } from './diagnostics'
import type { SyncSettings } from './sync-settings'
import type { AcademicResult } from './academic'
import type { AccountResult, SignInInput } from './accounts'
import type {
  AccessSnapshot,
  AiPreferences,
  CloudAnswer,
  CloudCatalog,
  CloudRequest,
  LoginProvider,
} from './platform'

export const aiChannels = {
  get: 'ai:get',
  save: 'ai:save',
  reset: 'ai:reset',
  models: 'ai:models',
  cancelModels: 'ai:cancel-models',
  test: 'ai:test',
  practice: 'ai:practice',
  review: 'ai:review',
  cancel: 'ai:cancel',
  progress: 'ai:progress',
} as const

export const appInfoChannel = 'app:info'

export const windowChannels = {
  read: 'window:read',
  run: 'window:run',
  changed: 'window:changed',
} as const

export const repositoryUrl = 'https://github.com/dynrbni/moodle-pilot'
export const windowCommands = [
  'back',
  'forward',
  'repository',
  'releases',
  'prepare-exam',
  'restore-exam',
] as const
export type WindowCommand = (typeof windowCommands)[number]

export interface WindowState {
  fullscreen: boolean
  canGoBack: boolean
  canGoForward: boolean
}

export interface AppInfo {
  version: string
  electron: string
  arch: string
}

export interface DesktopApi extends LearningApi {
  getPlatformAccess(): Promise<AccessSnapshot>
  onPlatformAccess(callback: (access: AccessSnapshot) => void): () => void
  retryPlatformAccess(): Promise<void>
  signInPlatform(provider: LoginProvider): Promise<void>
  cancelPlatformSignIn(): Promise<void>
  signOutPlatform(): Promise<void>
  claimLocalWorkspace(): Promise<void>
  openPlatformUpdate(): Promise<void>
  dismissAnnouncement(id: string): Promise<void>
  requestPlatformAccountDeletion(): Promise<void>
  getAiPreferences(): Promise<AiPreferences>
  saveAiPreferences(input: AiPreferences): Promise<AiPreferences>
  getCloudCatalog(): Promise<CloudCatalog>
  runCloudPractice(input: CloudRequest): Promise<{ status: string; answers?: CloudAnswer[] }>
  cancelCloudPractice(id: string): Promise<void>
  getAiConfiguration(): Promise<AiResult<AiConfiguration>>
  saveAiConfiguration(input: AiSettingsInput): Promise<AiResult<AiConfiguration>>
  resetAiConfiguration(): Promise<AiResult<AiConfiguration>>
  getAiModels(input: AiSettingsInput, force?: boolean): Promise<AiResult<AiCatalog>>
  cancelAiModels(): Promise<void>
  testAiConnection(input: AiSettingsInput): Promise<AiResult<AiCatalog>>
  runPracticeAi(
    account: string,
    location: ActivityLocation,
    request: PracticeRequest,
  ): Promise<AiResult<PracticeRunResult>>
  explainQuizQuestion(
    account: string,
    location: ActivityLocation,
    attemptId: number,
    slot: number,
  ): Promise<AiResult<string>>
  cancelPracticeAi(requestId: string): Promise<void>
  onPracticeAiProgress(callback: (progress: PracticeProgress) => void): () => void

  runAssignment<T extends AssignmentCommand>(
    account: string,
    location: ActivityLocation,
    command: T,
  ): Promise<AssignmentResult<T>>
  runQuiz<T extends QuizCommand>(
    account: string,
    location: ActivityLocation,
    command: T,
  ): Promise<QuizResult<T>>
  openQuizInBrowser(account: string, moduleId: number): Promise<void>
  getAppInfo(): Promise<AppInfo>
  getWindowState(): Promise<WindowState>
  runWindowCommand(command: WindowCommand): Promise<void>
  onWindowChange(callback: () => void): () => void
  getAccounts(): Promise<AccountResult>
  signIn(input: SignInInput): Promise<AccountResult>
  selectAccount(id: string): Promise<AccountResult>
  checkAccount(id: string): Promise<AccountResult>
  signOut(id: string): Promise<AccountResult>
  removeAccount(id: string): Promise<AccountResult>
  getAcademic(accountId: string): Promise<AcademicResult>
  syncAcademic(accountId: string): Promise<AcademicResult>
  onAcademicChange(callback: (accountId?: string) => void): () => void
  onNetworkReconnect(): Promise<void>
  getDiagnostics(accountId: string): Promise<DiagnosticResult>
  runDiagnostics(accountId: string, action: DiagnosticAction): Promise<DiagnosticResult>
  copyDiagnosticReport(accountId: string): Promise<DiagnosticResult>
  getSyncSettings(): Promise<SyncSettings>
  saveSyncSettings(settings: SyncSettings): Promise<SyncSettings>
  clearAcademicCache(accountId: string): Promise<boolean>
}
