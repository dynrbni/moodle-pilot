import { safeStorage } from 'electron'
import { rmSync } from 'node:fs'
import { z } from 'zod'
import { readLocalFile, writeLocalFile } from '../local-file'

const valuesSchema = z.record(z.string(), z.string())
const sessionSchema = z
  .object({
    access_token: z.string(),
    refresh_token: z.string(),
    user: z.object({}).loose(),
    expires_at: z.number().optional(),
    expires_in: z.number().optional(),
    token_type: z.string(),
  })
  .strip()

export class SecureAuthStorage {
  private values: Record<string, string> = {}
  locked = false

  constructor(private readonly file: string) {
    try {
      const raw = readLocalFile(file, z.string())
      if (raw) {
        this.requireEncryption()
        this.values = valuesSchema.parse(
          JSON.parse(safeStorage.decryptString(Buffer.from(raw, 'base64'))),
        )
      }
    } catch {
      this.locked = true
    }
  }

  requireEncryption() {
    if (
      !safeStorage.isEncryptionAvailable() ||
      (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')
    ) {
      throw new Error('Secure credential storage is unavailable.')
    }
  }

  getItem(key: string): string | null {
    return this.values[key] ?? null
  }

  setItem(key: string, value: string) {
    const filtered = key.endsWith('-auth-token')
      ? JSON.stringify(sessionSchema.parse(JSON.parse(value)))
      : value
    this.save({ ...this.values, [key]: filtered })
  }

  removeItem(key: string) {
    if (!(key in this.values)) return
    const next = { ...this.values }
    delete next[key]
    this.save(next)
  }

  clear() {
    rmSync(this.file, { force: true })
    this.values = {}
    this.locked = false
  }

  private save(values: Record<string, string>) {
    if (this.locked) throw new Error('Saved credentials could not be unlocked.')
    if (Object.keys(values).length === 0) {
      this.clear()
    } else {
      this.requireEncryption()
      writeLocalFile(
        this.file,
        safeStorage.encryptString(JSON.stringify(values)).toString('base64'),
      )
      this.values = values
    }
  }
}
