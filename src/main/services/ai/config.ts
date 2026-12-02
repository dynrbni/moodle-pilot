import { app, safeStorage } from 'electron'
import { join } from 'node:path'
import { z } from 'zod'
import { aiSettingsSchema, defaultAiSettings } from '../../../shared/ai'
import type { AiSettingsInput } from '../../../shared/ai'
import { readLocalFile, writeLocalFile } from '../../local-file'
import { AiError, providerUrl, RouterProvider } from './provider'

const storedSchema = aiSettingsSchema.extend({ encryptedKey: z.string().optional() })

export class AiConfigurationStore {
  private readonly file = join(app.getPath('userData'), 'ai-configuration.json')

  private load() {
    return (
      readLocalFile(this.file, storedSchema) ?? { ...defaultAiSettings, encryptedKey: undefined }
    )
  }

  get() {
    const { encryptedKey, ...settings } = this.load()
    return { ...settings, hasKey: Boolean(encryptedKey) }
  }

  save(input: AiSettingsInput) {
    const { key, ...settings } = input
    const baseUrl = providerUrl(settings.baseUrl)
    const previous = this.load()
    let encryptedKey = previous.baseUrl === baseUrl ? previous.encryptedKey : undefined
    if (key === null) encryptedKey = undefined
    if (key) {
      this.requireStorage()
      encryptedKey = safeStorage.encryptString(key).toString('base64')
    }
    writeLocalFile(this.file, { ...settings, baseUrl, encryptedKey })
    return this.get()
  }

  reset() {
    writeLocalFile(this.file, defaultAiSettings)
    return this.get()
  }

  provider(input?: AiSettingsInput) {
    const saved = this.load()
    const { key, ...settings } = input ?? { ...this.get(), key: undefined }
    const baseUrl = providerUrl(settings.baseUrl)
    if (key) return new RouterProvider({ ...settings, baseUrl }, key)
    if (key === null || !saved.encryptedKey || saved.baseUrl !== baseUrl)
      throw new AiError('Enter a 9Router API key for this URL.')
    this.requireStorage()
    return new RouterProvider(
      { ...settings, baseUrl },
      safeStorage.decryptString(Buffer.from(saved.encryptedKey, 'base64')),
    )
  }

  private requireStorage() {
    if (
      !safeStorage.isEncryptionAvailable() ||
      (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')
    )
      throw new AiError('Secure credential storage is unavailable on this device.')
  }
}
