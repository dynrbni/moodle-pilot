import { join } from 'node:path'
import { aiPreferences, cloudCatalog } from '../../shared/platform'
import type { AiPreferences, CloudRequest } from '../../shared/platform'
import type { PlatformAccess } from './access'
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
    return (
      readLocalFile(this.file, aiPreferences) ?? {
        provider: this.hasPersonalConfiguration() ? '9router' : 'moodlepilot',
        reasoning: 'balanced',
      }
    )
  }

  save(input: AiPreferences) {
    const status = this.access.read()
    if (status.state !== 'READY' || (input.provider === '9router' && !status.personalAi)) {
      throw new Error('This provider is unavailable.')
    }
    writeLocalFile(this.file, input)
    return input
  }

  async catalog() {
    const catalog = cloudCatalog.parse(await this.access.catalog())
    if (catalog.status !== 'AVAILABLE') return catalog
    const { status } = await this.access.checkAiConnection()
    return { ...catalog, status: status === 'OK' ? 'AVAILABLE' : status }
  }

  async run(sender: number, input: CloudRequest) {
    const status = this.access.read()
    const settings = this.preferences()
    if (status.state !== 'READY' || settings.provider !== 'moodlepilot' || !status.cloudAi) {
      throw new Error('MoodlePilot AI is unavailable.')
    }
    if (new Set(input.items).size !== input.items.length || this.requests.size) {
      throw new Error('Choose distinct questions and wait for the active request to finish.')
    }
    const key = `${sender}:${input.id}`
    const controller = new AbortController()
    this.requests.set(key, controller)
    try {
      return await this.access.runAi(
        { ...input, mode: settings.reasoning },
        AbortSignal.any([controller.signal, AbortSignal.timeout(90_000)]),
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
