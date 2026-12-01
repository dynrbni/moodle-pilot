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
}
