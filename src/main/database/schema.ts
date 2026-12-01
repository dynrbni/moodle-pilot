import { sqliteTable, text } from 'drizzle-orm/sqlite-core'
import type { AcademicStatus } from '../../shared/academic'

export const academicCache = sqliteTable('academic_cache', {
  accountId: text('account_id').primaryKey(),
  status: text('status', { mode: 'json' }).$type<AcademicStatus>().notNull(),
})
