import type { DiagnosticAction, DiagnosticResult } from './diagnostics'
import type { SyncSettings } from './sync-settings'
import type { AcademicResult } from './academic'
import type { AccountResult, SignInInput } from './accounts'

export const appInfoChannel = 'app:info'

export interface AppInfo {
  version: string
}

export interface DesktopApi {
  getAppInfo(): Promise<AppInfo>
  getAccounts(): Promise<AccountResult>
  signIn(input: SignInInput): Promise<AccountResult>
  selectAccount(id: string): Promise<AccountResult>
  checkAccount(id: string): Promise<AccountResult>
  signOut(id: string): Promise<AccountResult>
  removeAccount(id: string): Promise<AccountResult>
  getAcademic(accountId: string): Promise<AcademicResult>
  syncAcademic(accountId: string): Promise<AcademicResult>
  openMoodle(accountId: string, kind: 'course' | 'module', id: number): Promise<boolean>
  onAcademicChange(callback: (accountId?: string) => void): () => void
  onNetworkReconnect(): Promise<void>
  getDiagnostics(accountId: string): Promise<DiagnosticResult>
  runDiagnostics(accountId: string, action: DiagnosticAction): Promise<DiagnosticResult>
  copyDiagnosticReport(accountId: string): Promise<DiagnosticResult>
  getSyncSettings(): Promise<SyncSettings>
  saveSyncSettings(settings: SyncSettings): Promise<SyncSettings>
  clearAcademicCache(accountId: string): Promise<boolean>
}
