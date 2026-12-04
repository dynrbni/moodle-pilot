import { join } from 'node:path'
import { aiPreferences, cloudCatalog } from '../../shared/platform'
import type { AiPreferences, CloudRequest } from '../../shared/platform'
import type { PlatformAccess } from './access'
import { cloudStatus } from '../../shared/cloud-ai-status'
import { AiError } from '../services/ai/provider'
import { readLocalFile, writeLocalFile } from '../local-file'

export class ManagedAi {
  private readonly file: string
  private readonly requests = new Map<string, AbortController>()

  constructor(
    directory: string,
    private readonly access: PlatformAccess,
    private readonly hasPersonalConfiguration: () => boolean,
  ) {
    this.file = join(directory, 'ai-provider.json')
  }

  preferences(): AiPreferences {
    return this.configuredPreferences(
      readLocalFile(this.file, aiPreferences) ?? { provider: 'moodlepilot', reasoning: 'balanced' },
    )
  }

  private configuredPreferences(input: AiPreferences): AiPreferences {
    return input.provider === '9router' && !this.hasPersonalConfiguration()
      ? { ...input, provider: 'moodlepilot' }
      : input
  }

  save(input: AiPreferences) {
    const status = this.access.read()
    if (status.state !== 'READY' || (input.provider === '9router' && !status.personalAi)) {
      throw new Error('This provider is unavailable.')
    }
    const preferences = this.configuredPreferences(input)
    writeLocalFile(this.file, preferences)
    return preferences
  }

  async catalog() {
    const catalog = cloudCatalog.parse(await this.access.catalog())
    if (catalog.status !== 'AVAILABLE') return catalog
    const { status } = await this.access.checkAiConnection()
    return { ...catalog, status: status === 'OK' ? 'AVAILABLE' : status }
  }

  async run(
    sender: number,
    input: CloudRequest,
    options?: {
      signal?: AbortSignal
      purpose?: 'quiz-answer'
      repairChoices?: boolean
    },
  ) {
    const status = this.access.read()
    const settings = this.preferences()
    if (status.state !== 'READY' || settings.provider !== 'moodlepilot') {
      throw new AiError('MoodlePilot AI is unavailable.')
    }
    if (!status.cloudAi) throw new AiError(cloudStatus('AI_DISABLED'))
    if (new Set(input.items).size !== input.items.length || this.requests.size) {
      throw new Error('Choose distinct questions and wait for the active request to finish.')
    }
    const key = `${sender}:${input.id}`
    const controller = new AbortController()
    this.requests.set(key, controller)
    try {
      const signals = [controller.signal, AbortSignal.timeout(90_000)]
      if (options?.signal) signals.push(options.signal)
      return await this.access.runAi(
        {
          ...input,
          mode: settings.reasoning,
          ...(options?.purpose ? { purpose: options.purpose } : {}),
          ...(options?.repairChoices ? { repairChoices: true } : {}),
        },
        AbortSignal.any(signals),
      )
    } finally {
      this.requests.delete(key)
      void this.access.refresh()
    }
  }

  cancel(sender: number, id: string) {
    this.requests.get(`${sender}:${id}`)?.abort()
  }

  pause() {
    for (const request of this.requests.values()) request.abort()
  }
}
