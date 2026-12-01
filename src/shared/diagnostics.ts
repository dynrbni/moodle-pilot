import type { MoodleErrorCode } from './accounts'

export const diagnosticServices = [
  'profile',
  'courses',
  'contents',
  'assignments',
  'quizzes',
  'events',
  'grades',
] as const
export type DiagnosticService = (typeof diagnosticServices)[number]
export type DiagnosticState =
  'operational' | 'partial' | 'restricted' | 'unsupported' | 'failed' | 'not_tested'

export interface ServiceDiagnostics {
  state: DiagnosticState
  durationMs?: number
  validation?: 'passed' | 'failed' | 'not_received'
  error?: MoodleErrorCode
  returned?: number
  persisted?: number
  method?: string
  restricted?: number
  at?: number
}

export type DiagnosticServices = Partial<Record<DiagnosticService, ServiceDiagnostics>>

export const diagnosticLabels: Record<DiagnosticService, string> = {
  profile: 'Authentication and profile',
  courses: 'Courses',
  contents: 'Course contents',
  assignments: 'Assignments',
  quizzes: 'Quizzes',
  events: 'Calendar',
  grades: 'Grades',
}

export const diagnosticCapabilities = {
  profile: ['core_webservice_get_site_info'],
  courses: [
    'core_enrol_get_users_courses',
    'core_course_get_enrolled_courses_by_timeline_classification',
  ],
  contents: [
    'core_course_get_contents',
    'mod_resource_get_resources_by_courses',
    'mod_folder_get_folders_by_courses',
    'mod_page_get_pages_by_courses',
    'mod_book_get_books_by_courses',
    'mod_resource_view_resource',
    'mod_folder_view_folder',
    'mod_page_view_page',
    'mod_book_view_book',
    'core_completion_update_activity_completion_status_manually',
  ],
  assignments: [
    'mod_assign_get_assignments',
    'mod_assign_get_submission_status',
    'mod_assign_save_submission',
    'mod_assign_submit_for_grading',
  ],
  quizzes: [
    'mod_quiz_get_quizzes_by_courses',
    'mod_quiz_get_user_attempts',
    'mod_quiz_get_quiz_access_information',
    'mod_quiz_get_attempt_access_information',
    'mod_quiz_start_attempt',
    'mod_quiz_view_attempt',
    'mod_quiz_get_attempt_data',
    'mod_quiz_save_attempt',
    'mod_quiz_get_attempt_summary',
    'mod_quiz_process_attempt',
    'mod_quiz_get_attempt_review',
  ],
  events: ['core_calendar_get_action_events_by_timesort', 'core_calendar_get_calendar_events'],
  grades: ['gradereport_user_get_grade_items'],
} as const satisfies Record<DiagnosticService, readonly string[]>

export const diagnosticActions = ['connection', 'all', ...diagnosticServices] as const
export type DiagnosticAction = (typeof diagnosticActions)[number]

export interface DiagnosticReport {
  server: string
  version?: string
  release?: string
  session: 'saved' | 'temporary' | 'signed_out' | 'unavailable'
  connection: 'reachable' | 'unreachable' | 'not_tested'
  authentication: 'verified' | 'failed' | 'not_tested'
  capabilityCount: number
  capabilities: Record<string, boolean>
  syncStatus: string
  lastAttempt?: number
  lastSuccessfulSync?: number
  services: DiagnosticServices
  displayed: Partial<Record<DiagnosticService, number>>
}

export type DiagnosticResult =
  { ok: true; data: DiagnosticReport } | { ok: false; error: MoodleErrorCode }

export const diagnosticChannels = {
  read: 'diagnostics:read',
  run: 'diagnostics:run',
  copy: 'diagnostics:copy',
} as const
