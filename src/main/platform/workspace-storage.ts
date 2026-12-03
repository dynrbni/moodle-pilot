import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { readLocalFile, writeLocalFile } from '../local-file'

const legacyData = [
  'moodle-accounts.json',
  'academic.sqlite',
  'ai-configuration.json',
  'learning-drafts',
  'learning-resources',
  'sync-settings.json',
]

export class WorkspaceStorage {
  private readonly binding: string

  constructor(private readonly root: string) {
    this.binding = join(root, 'moodlepilot-legacy-owner.json')
  }

  private get legacyOwner() {
    return readLocalFile(this.binding, z.uuid())
  }

  hasLegacy(account: string) {
    return (
      !this.legacyOwner &&
      legacyData.some((name) => existsSync(join(this.root, name))) &&
      !this.hasNewData(account)
    )
  }

  private hasNewData(account: string) {
    return legacyData.some((name) =>
      existsSync(join(this.root, 'platform-accounts', account, name)),
    )
  }

  claim(account: string) {
    if (!this.hasLegacy(account))
      throw new Error('There is no unassigned MoodlePilot data to import.')
    writeLocalFile(this.binding, account)
  }

  directory(account: string) {
    if (this.legacyOwner === account) return this.root
    const directory = join(this.root, 'platform-accounts', account)
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    return directory
  }
}
