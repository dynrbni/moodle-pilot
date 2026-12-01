export const appInfoChannel = 'app:info'

export interface AppInfo {
  version: string
}

export interface DesktopApi {
  getAppInfo(): Promise<AppInfo>
}
