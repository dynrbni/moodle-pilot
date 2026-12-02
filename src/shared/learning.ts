import type { MoodleErrorCode } from './accounts'

export const learningChannels = {
  openQuiz: 'learning:open-quiz',
  activity: 'learning:activity',
  quiz: 'learning:quiz',
  assignment: 'learning:assignment',
  chapter: 'learning:chapter',
  completion: 'learning:completion',
  prepareFile: 'learning:prepare-file',
  readFile: 'learning:read-file',
  download: 'learning:download',
  cancel: 'learning:cancel',
  release: 'learning:release',
  progress: 'learning:progress',
  cache: 'learning:cache',
  clear: 'learning:clear',
} as const

export const maxUploadBytes = 32 * 1024 * 1024

export const nativeActivityTypes = [
  'resource',
  'folder',
  'page',
  'book',
  'quiz',
  'assign',
  'label',
] as const
export type NativeActivityType = (typeof nativeActivityTypes)[number]

export interface ActivityLocation {
  courseId: number
  moduleId: number
}

export interface LearningFile {
  id: string
  name: string
  path: string
  mime?: string
  size?: number
  modified?: number
  cached: boolean
}

export interface BookChapter {
  fileId: string
  title: string
  depth: number
}

export interface LearningActivity extends ActivityLocation {
  name: string
  section: string
  instanceId?: number
  tracking?: number
  type: string
  html?: string
  files: LearningFile[]
  chapters?: BookChapter[]
  offline: boolean
}

export interface OpenLearningFile {
  ticket: string
  size: number
  mime: string
  cached: boolean
}

export interface LearningCacheInfo {
  bytes: number
  files: number
  limitMiB: number
}

export type LearningResult<T> = { ok: true; data: T } | { ok: false; error: MoodleErrorCode }

export interface LearningApi {
  getLearningActivity(
    accountId: string,
    location: ActivityLocation,
  ): Promise<LearningResult<LearningActivity>>
  setLearningCompletion(
    accountId: string,
    location: ActivityLocation,
    completed: boolean,
  ): Promise<LearningResult<boolean>>
  getLearningChapter(
    accountId: string,
    location: ActivityLocation,
    fileId: string,
  ): Promise<LearningResult<string>>
  prepareLearningFile(
    accountId: string,
    location: ActivityLocation,
    fileId: string,
    requestId: string,
  ): Promise<LearningResult<OpenLearningFile>>
  readLearningFile(
    accountId: string,
    ticket: string,
    offset: number,
    length: number,
  ): Promise<LearningResult<Uint8Array>>
  downloadLearningFile(accountId: string, ticket: string): Promise<LearningResult<boolean>>
  cancelLearningRequest(accountId: string, requestId: string): Promise<void>
  releaseLearningFile(accountId: string, ticket: string): Promise<void>
  onLearningProgress(callback: (id: string, received: number, total?: number) => void): () => void
  getLearningCache(accountId: string, limitMiB?: number): Promise<LearningResult<LearningCacheInfo>>
  clearLearningCache(accountId: string): Promise<LearningResult<boolean>>
}
