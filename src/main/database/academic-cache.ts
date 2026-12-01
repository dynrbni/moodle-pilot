import { createClient } from '@libsql/client/sqlite3'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/libsql'
import { closeSync, mkdirSync, openSync } from 'node:fs'
import { dirname } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { AcademicStatus } from '../../shared/academic'
import { migration } from './migrations/0001-academic-cache'
import { academicCache } from './schema'

export class AcademicCache {
  private readonly ready

  constructor(path: string) {
    this.ready = this.open(path)
  }

  private async open(path: string) {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
    closeSync(openSync(path, 'a', 0o600))
    const client = createClient({ url: pathToFileURL(path).href })
    try {
      await client.execute('PRAGMA foreign_keys = ON')
      await client.execute('PRAGMA secure_delete = ON')
      const { rows } = await client.execute('PRAGMA user_version')
      const version = rows[0]?.[0]
      if (version === 0) await client.batch([migration, 'PRAGMA user_version = 1'], 'write')
      else if (version !== 1) throw new Error('Unsupported database schema.')
      const integrity = await client.execute('PRAGMA quick_check(1)')
      if (integrity.rows[0]?.[0] !== 'ok') throw new Error('Local cache integrity check failed.')
      return { db: drizzle(client), client }
    } catch (error) {
      client.close()
      throw error
    }
  }

  async read(id: string): Promise<AcademicStatus | undefined> {
    const { db } = await this.ready
    const [row] = await db.select().from(academicCache).where(eq(academicCache.accountId, id))
    return row?.status
  }

  async write(id: string, status: AcademicStatus): Promise<void> {
    const { db } = await this.ready
    await db
      .insert(academicCache)
      .values({ accountId: id, status })
      .onConflictDoUpdate({ target: academicCache.accountId, set: { status } })
  }

  async remove(id: string): Promise<void> {
    const { db } = await this.ready
    await db.delete(academicCache).where(eq(academicCache.accountId, id))
  }

  async close(): Promise<void> {
    const { client } = await this.ready
    client.close()
  }
}
