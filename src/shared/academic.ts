import type { DiagnosticServices } from './diagnostics'
import type { MoodleErrorCode } from './accounts'

export interface Course {
  id: number
  name: string
  shortName: string
  summary: string
  progress?: number
  completed?: boolean
  lastAccess?: number
  timeline?: 'inprogress' | 'future' | 'past' | 'hidden'
  contentsError?: MoodleErrorCode
  sections?: {
    id: number
    name: string
    summary?: string
    visible?: boolean
    modules: CourseModule[]
  }[]
}

export interface CourseModule {
  id: number
  name: string
  type: string
  description: string
  available: boolean
  restriction: string
  completed?: boolean
  completionTracking?: number
}

export interface Assignment {
  id: number
  courseId: number
  moduleId: number
  name: string
  instructions: string
  attachments: string[]
  opens?: number
  due?: number
  closes?: number
  maxGrade?: number
  submissionsDisabled: boolean
  detailError?: MoodleErrorCode
  status?: 'new' | 'draft' | 'submitted' | 'graded' | 'closed'
}

export interface Quiz {
  id: number
  courseId: number
  moduleId: number
  name: string
  description: string
  opens?: number
  closes?: number
  timeLimit?: number
  attemptLimit?: number
  maxGrade?: number
  navigation?: string
  detailError?: MoodleErrorCode
  attempts?: { id: number; number: number; state: string; finished?: number }[]
}

export interface CalendarEvent {
  id: number
  name: string
  courseId?: number
  date: number
  type?: string
  moduleId?: number
  activityId?: number
  activityType?: string
}

export interface GradeItem {
  id: number
  courseId: number
  name: string
  grade?: string
  maxGrade?: string
  feedback: string
}

export interface AcademicData {
  courses: Course[]
  assignments: Assignment[]
  quizzes: Quiz[]
  events: CalendarEvent[]
  grades: GradeItem[]
}

export type AcademicSection = keyof AcademicData
export type Dataset<T> =
  | { state: 'pending' | 'unsupported'; items: T }
  | { state: 'ready'; items: T; updatedAt: number }
  | { state: 'partial'; items: T; updatedAt: number; error: MoodleErrorCode }
  | { state: 'error'; items: T; updatedAt?: number; error: MoodleErrorCode }

export type AcademicSnapshot = { [K in AcademicSection]: Dataset<AcademicData[K]> }
export interface AcademicStatus {
  snapshot: AcademicSnapshot
  status: 'idle' | 'syncing' | 'synced' | 'partial' | 'offline' | 'reauthenticate' | 'error'
  lastAttempt?: number
  lastSuccessfulSync?: number
  services?: DiagnosticServices
}
export type AcademicResult =
  { ok: true; data: AcademicStatus } | { ok: false; error: MoodleErrorCode }

export const academicChannels = {
  read: 'academic:read',
  sync: 'academic:sync',
  changed: 'academic:changed',
  online: 'academic:online',
} as const
