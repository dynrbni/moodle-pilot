import { app } from 'electron'
import { join } from 'node:path'
import { z } from 'zod'
import { defaultSyncSettings } from '../../../shared/sync-settings'
import type { SyncSettings } from '../../../shared/sync-settings'
import { readLocalFile, writeLocalFile } from '../../local-file'
import { MoodleError } from './client'

export const syncSettingsSchema = z.object({
  automatic: z.boolean(),
  intervalMinutes: z.int().min(2).max(120),
  timeoutSeconds: z.int().min(5).max(120),
  readRetries: z.int().min(0).max(5),
  deadlineNotifications: z.boolean(),
})

const path = () => join(app.getPath('userData'), 'sync-settings.json')

export function readSyncSettings(): SyncSettings {
  try {
    return readLocalFile(path(), syncSettingsSchema) ?? defaultSyncSettings
  } catch {
    throw new MoodleError('storage')
  }
}

export function saveSyncSettings(settings: SyncSettings): SyncSettings {
  try {
    writeLocalFile(path(), settings)
    return settings
  } catch {
    throw new MoodleError('storage')
  }
}
