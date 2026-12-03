import { app, safeStorage } from 'electron'
import { createHash } from 'node:crypto'
import { basename, join } from 'node:path'
import { z } from 'zod'
import { readLocalFile, writeLocalFile } from '../../local-file'
import { accountIdSchema, accountSchema } from '../../../shared/account-schemas'
import type { Account, Accounts, SignInInput } from '../../../shared/accounts'
import { MoodleClient, MoodleError } from './client'

const recordsSchema = z.object({
  activeId: accountIdSchema.nullable(),
  entries: z.array(accountSchema.extend({ encryptedToken: z.string().optional() })),
})

type Records = z.infer<typeof recordsSchema>
type RecordEntry = Records['entries'][number]

function encryptedStorageAvailable(): boolean {
  return (
    safeStorage.isEncryptionAvailable() &&
    (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text')
  )
}

export class AccountService {
  private readonly file: string
  private readonly salt: string
  private readonly memoryTokens = new Map<string, string>()

  constructor(
    directory = app.getPath('userData'),
    private readonly access = () => true,
  ) {
    this.file = join(directory, 'moodle-accounts.json')
    this.salt = directory === app.getPath('userData') ? '' : basename(directory)
  }

  list(): Accounts {
    const state = this.load()
    return {
      activeId: state.activeId,
      entries: state.entries.map(({ encryptedToken, ...account }) => ({
        ...account,
        session: this.memoryTokens.has(account.id)
          ? 'temporary'
          : encryptedToken
            ? encryptedStorageAvailable()
              ? 'saved'
              : 'unavailable'
            : 'signed_out',
      })),
    }
  }

  async signIn(input: SignInInput): Promise<Accounts> {
    const existing = input.reauthenticateId
      ? this.requireAccount(this.load(), input.reauthenticateId)
      : undefined
    const client = new MoodleClient(input.server, input.allowLocalHttp)
    if (existing && existing.server !== client.server) throw new MoodleError('invalid_input')

    const { token, site } = await client.signIn(input)
    if (!this.access()) throw new MoodleError('cancelled')
    const id = createHash('sha256')
      .update(client.server)
      .update('\0')
      .update(String(site.userid))
      .update(this.salt)
      .digest('hex')
    if (existing && existing.id !== id) throw new MoodleError('invalid_input')

    const state = this.load()
    if (existing) this.requireAccount(state, existing.id)

    const entry: RecordEntry = {
      id,
      server: client.server,
      userId: site.userid,
      username: site.username,
      displayName: site.fullname?.trim() || site.username,
      institution: site.sitename,
      uploadFiles: site.uploadfiles,
      downloadFiles: site.downloadfiles,
      maxUploadBytes:
        site.usermaxuploadfilesize && site.usermaxuploadfilesize > 0
          ? site.usermaxuploadfilesize
          : undefined,
      moodleVersion: site.version,
      moodleRelease: site.release,
      capabilities: [...new Set(site.functions.map(({ name }) => name))].sort(),
    }

    if (encryptedStorageAvailable()) {
      try {
        entry.encryptedToken = safeStorage.encryptString(token).toString('base64')
      } catch {
        throw new MoodleError('storage')
      }
    } else if (state.entries.find((account) => account.id === id)?.encryptedToken) {
      throw new MoodleError('storage')
    }

    this.save({
      activeId: id,
      entries: state.entries.filter((previous) => previous.id !== id).concat(entry),
    })
    if (entry.encryptedToken) this.memoryTokens.delete(id)
    else this.memoryTokens.set(id, token)
    return this.list()
  }

  select(id: string): Accounts {
    const state = this.load()
    this.requireAccount(state, id)
    this.save({ ...state, activeId: id })
    return this.list()
  }

  async check(
    id: string,
    options: Parameters<MoodleClient['getSiteInfo']>[1] = { retries: 0 },
  ): Promise<Accounts> {
    const { client, token } = this.session(id)
    try {
      const site = await client.getSiteInfo(token, options)
      const state = this.load()
      const entry = this.requireAccount(state, id)
      if (this.token(entry) !== token) throw new MoodleError('cancelled')
      if (site.userid !== entry.userId) {
        this.signOut(id)
        throw new MoodleError('expired')
      }
      entry.capabilities = [...new Set(site.functions.map(({ name }) => name))].sort()
      entry.displayName = site.fullname?.trim() || site.username
      entry.institution = site.sitename
      entry.uploadFiles = site.uploadfiles
      entry.downloadFiles = site.downloadfiles
      entry.maxUploadBytes =
        site.usermaxuploadfilesize && site.usermaxuploadfilesize > 0
          ? site.usermaxuploadfilesize
          : undefined
      entry.moodleVersion = site.version ?? entry.moodleVersion
      entry.moodleRelease = site.release ?? entry.moodleRelease
      this.save(state)
      return this.list()
    } catch (error) {
      if (error instanceof MoodleError && error.code === 'expired') {
        this.expire(id, token)
      }
      throw error
    }
  }

  expire(id: string, token: string): void {
    const current = this.load().entries.find((entry) => entry.id === id)
    if (current && this.token(current) === token) this.signOut(id)
  }

  signOut(id: string): Accounts {
    const state = this.load()
    delete this.requireAccount(state, id).encryptedToken
    this.save(state)
    this.memoryTokens.delete(id)
    return this.list()
  }

  remove(id: string): Accounts {
    const state = this.load()
    this.requireAccount(state, id)
    const entries = state.entries.filter((entry) => entry.id !== id)
    this.save({
      entries,
      activeId: state.activeId === id ? (entries[0]?.id ?? null) : state.activeId,
    })
    this.memoryTokens.delete(id)
    return this.list()
  }

  session(id: string): { account: Account; client: MoodleClient; token: string } {
    const entry = this.requireAccount(this.load(), id)
    const token = this.token(entry)
    if (!token) throw new MoodleError('expired')
    const account = accountSchema.parse(entry)
    return { account, client: new MoodleClient(entry.server, true), token }
  }

  private token(entry: RecordEntry): string | undefined {
    if (!entry.encryptedToken) return this.memoryTokens.get(entry.id)
    if (!encryptedStorageAvailable()) throw new MoodleError('storage')
    try {
      return safeStorage.decryptString(Buffer.from(entry.encryptedToken, 'base64'))
    } catch {
      throw new MoodleError('storage')
    }
  }

  private requireAccount(state: Records, id: string): RecordEntry {
    const entry = state.entries.find((account) => account.id === id)
    if (!entry) throw new MoodleError('not_found')
    return entry
  }

  private load(): Records {
    if (!this.access()) throw new MoodleError('cancelled')
    try {
      return readLocalFile(this.file, recordsSchema) ?? { activeId: null, entries: [] }
    } catch {
      throw new MoodleError('storage')
    }
  }

  private save(state: Records): void {
    if (!this.access()) throw new MoodleError('cancelled')
    try {
      writeLocalFile(this.file, state)
    } catch {
      throw new MoodleError('storage')
    }
  }
}
