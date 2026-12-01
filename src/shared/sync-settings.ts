export interface SyncSettings {
  automatic: boolean
  intervalMinutes: number
  timeoutSeconds: number
  readRetries: number
  deadlineNotifications: boolean
}

export const defaultSyncSettings: SyncSettings = {
  automatic: true,
  intervalMinutes: 5,
  timeoutSeconds: 30,
  readRetries: 3,
  deadlineNotifications: false,
}

export const syncSettingsChannels = {
  read: 'sync-settings:read',
  write: 'sync-settings:write',
  clearCache: 'sync-settings:clear-cache',
} as const
