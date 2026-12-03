import { app, safeStorage } from 'electron'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { z } from 'zod'
import { aiSettingsSchema, defaultAiSettings } from '../../../shared/ai'
import type { AiCatalog, AiSettingsInput } from '../../../shared/ai'
import { readLocalFile, writeLocalFile } from '../../local-file'
import { AiError, providerUrl, RouterProvider } from './provider'

const storedSchema = aiSettingsSchema
  .extend({ encryptedKey: z.string().optional(), savedAt: z.int().positive().optional() })
  .strip()
const catalogMaxAge = 300_000

export class AiConfigurationStore {
  private readonly file: string
  private configurationRevision = 0
  private catalogCache?: { scope: string; catalog: AiCatalog }
  private catalogRequest?: {
    scope: string
    controller: AbortController
    result: Promise<AiCatalog>
  }

  constructor(directory = app.getPath('userData')) {
    this.file = join(directory, 'ai-configuration.json')
  }

  private clearCatalog() {
    this.cancelCatalog()
    this.catalogCache = undefined
  }

  cancelCatalog() {
    this.catalogRequest?.controller.abort()
    this.catalogRequest = undefined
  }

  private load() {
    return (
      readLocalFile(this.file, storedSchema) ?? { ...defaultAiSettings, encryptedKey: undefined }
    )
  }

  get() {
    const { encryptedKey, ...settings } = this.load()
    return { ...settings, hasKey: Boolean(encryptedKey) }
  }

  get revision() {
    return this.configurationRevision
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
    writeLocalFile(this.file, { ...settings, baseUrl, encryptedKey, savedAt: Date.now() })
    this.configurationRevision++
    if (baseUrl !== previous.baseUrl || key !== undefined) this.clearCatalog()
    return this.get()
  }

  reset() {
    writeLocalFile(this.file, { ...defaultAiSettings, savedAt: Date.now() })
    this.configurationRevision++
    this.clearCatalog()
    return this.get()
  }

  provider(input?: AiSettingsInput) {
    return this.gateway(input).provider
  }

  async catalog(input?: AiSettingsInput, force = false): Promise<AiCatalog> {
    const { scope, provider } = this.gateway(input)
    const pending = this.catalogRequest
    if (pending?.scope === scope) return pending.result
    pending?.controller.abort()
    const previous = this.catalogCache
    if (
      !force &&
      previous?.scope === scope &&
      Date.now() - previous.catalog.fetchedAt < catalogMaxAge
    )
      return { ...previous.catalog, cached: true }
    const controller = new AbortController()
    const result = provider
      .models(controller.signal)
      .then((models) => {
        if (controller.signal.aborted) throw new AiError('Model refresh cancelled.')
        const catalog = { models, fetchedAt: Date.now(), cached: false }
        this.catalogCache = { scope, catalog }
        return catalog
      })
      .finally(() => {
        if (this.catalogRequest?.controller === controller) this.catalogRequest = undefined
      })
    this.catalogRequest = { scope, controller, result }
    return result
  }

  async test(input: AiSettingsInput): Promise<AiCatalog> {
    const { scope, provider } = this.gateway(input)
    const catalog = await this.catalog(input)
    if (!input.model) return catalog
    const model = catalog.models.find(({ id }) => id === input.model)
    if (!model) throw new AiError('The selected 9Router model is unavailable.')
    if (input.reasoning === 'deep' && !model.reasoning)
      throw new AiError('Deep mode requires a model that advertises reasoning support in 9Router.')
    await provider.answer('Reply with OK.', 'Connection test.')
    if (
      this.catalogCache?.scope === scope &&
      this.catalogCache.catalog.fetchedAt === catalog.fetchedAt
    )
      this.catalogCache.catalog = { ...catalog, verifiedModel: model.id }
    return { ...catalog, verifiedModel: model.id }
  }

  private gateway(input?: AiSettingsInput) {
    const saved = this.load()
    const { key, ...settings } = input ?? { ...this.get(), key: undefined }
    const baseUrl = providerUrl(settings.baseUrl)
    let credential = key
    if (!credential) {
      if (key === null || !saved.encryptedKey || saved.baseUrl !== baseUrl)
        throw new AiError('Enter a 9Router API key for this URL.')
      this.requireStorage()
      credential = safeStorage.decryptString(Buffer.from(saved.encryptedKey, 'base64'))
    }
    const scope = createHash('sha256')
      .update(baseUrl + '\n' + credential)
      .digest('hex')
    return { scope, provider: new RouterProvider({ ...settings, baseUrl }, credential) }
  }

  private requireStorage() {
    if (
      !safeStorage.isEncryptionAvailable() ||
      (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')
    )
      throw new AiError('Secure credential storage is unavailable on this device.')
  }
}
