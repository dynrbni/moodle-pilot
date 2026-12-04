import { load } from 'cheerio'
import { z } from 'zod'
import type { PracticeRequest } from '../../../../shared/ai'
import type { ActivityLocation } from '../../../../shared/learning'
import type {
  NativeAttempt,
  NativeQuestion,
  QuizCommand,
  QuizDetails,
  QuizPage,
  QuizResponses,
  QuizReviewStatus,
  QuizSecurity,
} from '../../../../shared/quiz-workspace'
import { MoodleError } from '../client'
import { moodleText } from '../moodle-text'
import { decimal, flag, optionalText, remoteId, timestamp } from '../response-values'
import {
  educationalHtml,
  learningFileMetadata,
  questionMedia,
  safeFileName,
  type StoredFile,
} from './resource-files'
import {
  answerFields,
  matchesQuizAnswer,
  questionAnswered,
  questionRevision,
  quizQuestion,
  rawQuestion,
} from './quiz-questions'
import { PracticePermissionError, readPracticeGrant } from './practice-permission'
import type { PracticeAccess } from './practice-permission'
import { acceptedUploadType, uploadMoodleFile } from './moodle-upload'
import type { LearningResources } from './resources'
import type { LearningContext, LearningSession } from './session'

const status = z.object({ status: flag, warnings: z.array(z.unknown()).optional() })
const rawAttempt = z.object({
  id: remoteId,
  quiz: remoteId.optional(),
  userid: remoteId.optional(),
  uniqueid: remoteId.optional(),
  attempt: remoteId,
  state: z.string(),
  layout: optionalText,
  currentpage: timestamp,
  preview: flag,
  timestart: timestamp,
  timefinish: timestamp,
  sumgrades: decimal,
})
const attemptsSchema = z.object({ attempts: z.array(rawAttempt) })
const quizSchema = z.object({
  quizzes: z.array(
    z.object({
      id: remoteId,
      coursemodule: remoteId,
      name: z.string(),
      intro: optionalText,
      timeopen: timestamp,
      timeclose: timestamp,
      timelimit: timestamp,
      attempts: timestamp,
      grade: decimal,
      sumgrades: decimal,
      navmethod: optionalText,
      browsersecurity: optionalText,
      autosaveperiod: timestamp,
    }),
  ),
})
const accessSchema = z.object({
  canattempt: flag,
  canreviewmyattempts: flag,
  activerulenames: z.array(z.string()),
  preventaccessreasons: z.array(z.string()),
})
const attemptAccessSchema = z.object({
  endtime: timestamp,
  isfinished: flag,
  ispreflightcheckrequired: flag,
  preventnewattemptreasons: z.array(z.string()),
})
const attemptPageSchema = z.object({
  attempt: rawAttempt,
  nextpage: z.int(),
  questions: z.array(rawQuestion),
  messages: z.array(z.string()).optional(),
})
const reviewSchema = z.object({
  attempt: rawAttempt,
  grade: z.union([z.string(), z.number()]).nullish(),
  questions: z.array(rawQuestion),
  additionaldata: z.array(z.object({ title: z.string(), content: z.string() })),
})
const coreRules = new Set([
  'quizaccess_openclosedate',
  'quizaccess_timelimit',
  'quizaccess_numattempts',
  'quizaccess_delaybetweenattempts',
  'quizaccess_ipaddress',
  'quizaccess_password',
])
const sebRules = new Set(['quizaccess_seb', 'quizaccess_safebrowser'])

function quizSecurity(browserSecurity: string | undefined, rules: string[]): QuizSecurity {
  const passwordRequired = rules.includes('quizaccess_password')
  if (
    rules.some((rule) => sebRules.has(rule)) ||
    browserSecurity === 'safebrowser' ||
    browserSecurity === 'seb'
  ) {
    return { browser: 'seb', passwordRequired }
  }
  const secureRule = rules.includes('quizaccess_securewindow')
  const secureWindow = browserSecurity === 'securewindow' || (secureRule && !browserSecurity)
  const knownRules = rules.every(
    (rule) => coreRules.has(rule) || (secureWindow && rule === 'quizaccess_securewindow'),
  )
  if (!knownRules || (!secureWindow && browserSecurity && browserSecurity !== '-')) {
    return { browser: 'unsupported', passwordRequired }
  }
  // Keep Moodle's browser mode for reporting; the native workspace does not enforce it.
  return { browser: secureWindow ? 'secure-window' : 'standard', passwordRequired }
}
const participation = [
  'mod_quiz_get_attempt_data',
  'mod_quiz_save_attempt',
  'mod_quiz_get_attempt_summary',
  'mod_quiz_view_attempt',
  'mod_quiz_process_attempt',
]

function normalizeAttempt(raw: z.infer<typeof rawAttempt>): NativeAttempt {
  return {
    id: raw.id,
    number: raw.attempt,
    state: raw.state,
    started: raw.timestart || undefined,
    finished: raw.timefinish || undefined,
    page: raw.currentpage ?? 0,
  }
}

function active(attempt: { state: string }) {
  return attempt.state === 'inprogress' || attempt.state === 'overdue'
}

function preflight(password: string | undefined): Record<string, string> {
  return password
    ? { 'preflightdata[0][name]': 'quizpassword', 'preflightdata[0][value]': password }
    : {}
}

function quizHtml(context: LearningContext, html: string) {
  return educationalHtml(html, context.account.server, [], context.token)
}

async function ownAttempts(context: LearningContext, quizId: number) {
  const result = await context.call(
    'mod_quiz_get_user_attempts',
    {
      quizid: String(quizId),
      userid: String(context.account.userId),
      status: 'all',
      includepreviews: '0',
    },
    attemptsSchema,
  )
  return result.attempts.filter(
    (attempt) =>
      !attempt.preview &&
      (attempt.userid === undefined || attempt.userid === context.account.userId) &&
      (attempt.quiz === undefined || attempt.quiz === quizId),
  )
}

type QuizMetadata = z.infer<typeof quizSchema>['quizzes'][number]
type QuizAccess = z.infer<typeof accessSchema>

type PracticeQuestion = { page: number; question: NativeQuestion; files: StoredFile[] }

function practiceAttemptIssue(
  limits: z.infer<typeof attemptAccessSchema> | undefined,
  now: number,
) {
  if (!limits) return 'Moodle did not expose the attempt access check.'
  if (limits.endtime && limits.endtime <= now) return 'The Moodle attempt has expired.'
}

async function practiceAccess(
  context: LearningContext,
  location: ActivityLocation,
  quiz: QuizMetadata,
  access?: QuizAccess,
): Promise<PracticeAccess> {
  if (!access) return { allowed: false, issue: 'Moodle did not return quiz access rules.' }
  const security = quizSecurity(quiz.browsersecurity, access.activerulenames)
  if (security.browser === 'seb')
    return { allowed: false, issue: 'This quiz requires Safe Exam Browser.' }
  if (!access.canattempt || access.preventaccessreasons.length)
    return {
      allowed: false,
      issue:
        access.preventaccessreasons.map(moodleText).filter(Boolean).join(' ') ||
        'Moodle has not allowed participation in this quiz.',
    }
  if (
    ![
      'mod_quiz_get_attempt_access_information',
      'mod_quiz_get_attempt_data',
      'mod_quiz_save_attempt',
    ].every((method) => context.account.capabilities.includes(method))
  )
    return { allowed: false, issue: 'Moodle did not grant the required attempt API capabilities.' }

  return readPracticeGrant(context.account.server, location, quiz, context.signal)
}

export class NativeQuizzes {
  private readonly busy = new Set<string>()

  constructor(
    private readonly session: LearningSession,
    private readonly resources: LearningResources,
    private readonly onChanged: (account: string) => void,
  ) {}

  async withPractice<T>(
    account: string,
    location: ActivityLocation,
    request: PracticeRequest,
    signal: AbortSignal,
    process: (
      questions: PracticeQuestion[],
      context: LearningContext,
      revalidate: () => Promise<{ imageInput: boolean }>,
    ) => Promise<T>,
  ) {
    return this.session.run(
      account,
      async (context) => {
        const getQuiz = async () => {
          const { quizzes } = await context.call(
            'mod_quiz_get_quizzes_by_courses',
            { 'courseids[0]': String(location.courseId) },
            quizSchema,
          )
          const quiz = quizzes.find(({ coursemodule }) => coursemodule === location.moduleId)
          if (!quiz) throw new MoodleError('denied')
          return quiz
        }
        const expected = await getQuiz()
        let activePage: number | undefined
        const revalidate = async (current?: QuizMetadata) => {
          const quiz = current ?? (await getQuiz())
          if (
            quiz.id !== expected.id ||
            quiz.navmethod !== expected.navmethod ||
            quiz.browsersecurity !== expected.browsersecurity
          )
            throw new MoodleError('denied')
          const quizid = String(quiz.id)
          const attemptid = String(request.attemptId)
          const [access, attempts] = await Promise.all([
            context.call('mod_quiz_get_quiz_access_information', { quizid }, accessSchema),
            ownAttempts(context, quiz.id),
          ])
          const attempt = attempts.find(({ id }) => id === request.attemptId)
          if (attempt?.state !== 'inprogress')
            throw new PracticePermissionError(
              'Moodle did not return an active attempt for this quiz.',
            )
          const grant = await practiceAccess(context, location, quiz, access)
          if (!grant.allowed) throw new PracticePermissionError(grant.issue)
          context.check()
          const preflight = await context.call(
            'mod_quiz_get_attempt_access_information',
            { quizid, attemptid },
            attemptAccessSchema,
          )
          const issue = practiceAttemptIssue(preflight, context.now())
          if (issue) throw new PracticePermissionError(issue)
          if (quiz.navmethod === 'seq') {
            if (
              attempt.currentpage === undefined ||
              (activePage !== undefined && activePage !== attempt.currentpage) ||
              (request.target && request.target.page !== attempt.currentpage)
            )
              throw new MoodleError('denied')
            activePage = attempt.currentpage
          }
          context.check()
          return grant
        }
        await revalidate(expected)
        const questions: PracticeQuestion[] = []
        let page = request.target?.page ?? activePage ?? 0
        while (page >= 0 && page <= 1000) {
          context.check()
          const data = await context.call(
            'mod_quiz_get_attempt_data',
            {
              attemptid: String(request.attemptId),
              page: String(page),
            },
            attemptPageSchema,
          )
          if (
            data.attempt.id !== request.attemptId ||
            data.attempt.state !== 'inprogress' ||
            data.attempt.preview ||
            (data.attempt.userid !== undefined && data.attempt.userid !== context.account.userId) ||
            (data.attempt.quiz !== undefined && data.attempt.quiz !== expected.id) ||
            data.messages?.length
          )
            throw new MoodleError('denied')
          for (const raw of data.questions) {
            if (request.target && raw.slot !== request.target.slot) continue
            const { question, files } = quizQuestion(context, raw, data.attempt.uniqueid)
            if (question.type === 'description') continue
            question.revision = questionRevision(question)
            questions.push({ page, question, files })
            if (questions.length > 1000) throw new MoodleError('unsupported')
          }
          if (request.target || activePage !== undefined || data.nextpage < 0) break
          if (data.nextpage <= page || data.nextpage > 1000) throw new MoodleError('unsupported')
          page = data.nextpage
        }
        if (!questions.length) throw new MoodleError('unsupported')
        return process(questions, context, revalidate)
      },
      signal,
    )
  }

  async withReviewQuestion<T>(
    account: string,
    location: ActivityLocation,
    attemptId: number,
    slot: number,
    signal: AbortSignal,
    process: (
      question: { html: string; choices: string[]; files: StoredFile[]; imageInput: boolean },
      context: LearningContext,
      revalidate: () => Promise<void>,
    ) => Promise<T>,
  ) {
    return this.session.run(
      account,
      async (context) => {
        const { quizzes } = await context.call(
          'mod_quiz_get_quizzes_by_courses',
          { 'courseids[0]': String(location.courseId) },
          quizSchema,
        )
        const quiz = quizzes.find(({ coursemodule }) => coursemodule === location.moduleId)
        if (!quiz) throw new MoodleError('denied')
        const readReview = async () => {
          const [access, attempts] = await Promise.all([
            context.call(
              'mod_quiz_get_quiz_access_information',
              { quizid: String(quiz.id) },
              accessSchema,
            ),
            ownAttempts(context, quiz.id),
          ])
          if (
            !access.canreviewmyattempts ||
            !attempts.some((a) => a.id === attemptId && a.state === 'finished')
          )
            throw new PracticePermissionError('Moodle has not released review for this attempt.')
          const result = await context.call(
            'mod_quiz_get_attempt_review',
            { attemptid: String(attemptId), page: '-1' },
            reviewSchema,
          )
          if (
            result.attempt.id !== attemptId ||
            result.attempt.preview ||
            result.attempt.state !== 'finished' ||
            (result.attempt.quiz !== undefined && result.attempt.quiz !== quiz.id) ||
            (result.attempt.userid !== undefined &&
              result.attempt.userid !== context.account.userId)
          )
            throw new MoodleError('denied')
          const item = result.questions.find((question) => question.slot === slot)
          const $ = load(item?.html ?? '', {}, false)
          const html = $('.qtext').first().html()
          if (!html)
            throw new PracticePermissionError('Moodle has not released this question for review.')
          const files = questionMedia(context.account.server, html, result.attempt.uniqueid, slot)
          const choices = $('.answer [data-region="answer-label"] .flex-fill')
            .toArray()
            .map((option) => moodleText($(option).html()))
            .filter(Boolean)
          const grant = await readPracticeGrant(
            context.account.server,
            location,
            quiz,
            context.signal,
          )
          if (!grant.allowed) throw new PracticePermissionError(grant.issue)
          context.check()
          return {
            html: educationalHtml(html, context.account.server, files, context.token),
            choices,
            files,
            imageInput: grant.imageInput,
          }
        }
        const question = await readReview()
        return process(question, context, async () => {
          const latest = await readReview()
          if (
            latest.html !== question.html ||
            latest.choices.join('\n') !== question.choices.join('\n') ||
            (question.imageInput && !latest.imageInput)
          )
            throw new MoodleError('denied')
        })
      },
      signal,
    )
  }

  async execute(account: string, location: ActivityLocation, command: QuizCommand) {
    const lock = `${account}:${location.courseId}:${location.moduleId}`
    const exclusive = !['details', 'review-access', 'review'].includes(command.kind)
    if (exclusive && this.busy.has(lock)) throw new MoodleError('conflict')
    if (exclusive) this.busy.add(lock)
    const deadline = ['details', 'page', 'summary', 'review-access', 'review'].includes(
      command.kind,
    )
      ? AbortSignal.timeout(45_000)
      : undefined
    try {
      return await this.session.run(
        account,
        (context) => this.run(context, location, command),
        deadline,
      )
    } catch (error) {
      if (deadline?.aborted) throw new MoodleError('timeout')
      throw error
    } finally {
      if (exclusive) this.busy.delete(lock)
    }
  }

  private async run(
    context: LearningContext,
    location: ActivityLocation,
    command: QuizCommand,
  ): Promise<QuizResponses[keyof QuizResponses]> {
    const { account } = context
    const call: LearningContext['call'] = context.call
    const { quizzes } = await call(
      'mod_quiz_get_quizzes_by_courses',
      { 'courseids[0]': String(location.courseId) },
      quizSchema,
    )
    const quiz = quizzes.find(({ coursemodule }) => coursemodule === location.moduleId)
    if (!quiz) throw new MoodleError('denied')
    const quizid = String(quiz.id)
    const [access, initialAttempts] = await Promise.all([
      call('mod_quiz_get_quiz_access_information', { quizid }, accessSchema).catch(
        (error: unknown) => {
          if (
            command.kind === 'details' &&
            error instanceof MoodleError &&
            error.code === 'quiz_seb_required'
          )
            return undefined
          throw error
        },
      ),
      ownAttempts(context, quiz.id),
    ])
    let attempts = initialAttempts
    let unfinished = attempts.find(active)
    const security: QuizSecurity = access
      ? quizSecurity(quiz.browsersecurity, access.activerulenames)
      : { browser: 'seb' }
    const needsPassword = security.passwordRequired
    const timed = access?.activerulenames.includes('quizaccess_timelimit')
    const accessReasons = access?.preventaccessreasons ?? []
    const confirmTimeLimit =
      timed && quiz.timelimit && quiz.timelimit > 0 ? quiz.timelimit : undefined
    const securityIssue =
      security.browser === 'seb'
        ? 'This quiz requires Safe Exam Browser. Open it in Moodle and follow the exam instructions.'
        : security.browser === 'unsupported'
          ? 'Open this quiz in Moodle to use its required exam environment.'
          : undefined
    const available = participation.every((method) => account.capabilities.includes(method))
    const navigation =
      quiz.navmethod === 'free' || quiz.navmethod === 'seq'
        ? quiz.navmethod
        : !quiz.navmethod && (quiz.browsersecurity === '-' || quiz.browsersecurity === '')
          ? 'seq'
          : undefined
    const attemptIssue =
      securityIssue ??
      (!navigation
        ? 'Open this quiz in Moodle to use its configured navigation.'
        : !available
          ? 'This Moodle service does not expose the required manual participation functions.'
          : timed && !confirmTimeLimit
            ? 'Moodle requires a timed attempt and did not provide its time limit.'
            : undefined)
    const reviewCapability = access?.canreviewmyattempts
    const canReview =
      reviewCapability === true && account.capabilities.includes('mod_quiz_get_attempt_review')
    const checkAccess = (attemptid?: number) =>
      call(
        'mod_quiz_get_attempt_access_information',
        {
          quizid,
          ...(attemptid ? { attemptid: String(attemptid) } : {}),
        },
        attemptAccessSchema,
      )

    const getReview = (attemptId: number, page: '0' | '-1') =>
      call('mod_quiz_get_attempt_review', { attemptid: String(attemptId), page }, reviewSchema)

    if (command.kind === 'review-access') {
      const statuses: Record<number, QuizReviewStatus> = {}
      const finished = attempts.filter(({ state }) => state === 'finished').reverse()
      for (let index = 0; canReview && index < finished.length; index += 4) {
        await Promise.all(
          finished.slice(index, index + 4).map(async ({ id }) => {
            try {
              await getReview(id, '0')
              statuses[id] = 'allowed'
            } catch (error) {
              if (!(error instanceof MoodleError) || ['expired', 'cancelled'].includes(error.code))
                throw error
              statuses[id] = error.code === 'denied' ? 'denied' : 'unavailable'
            }
          }),
        )
      }
      return statuses
    }

    if (command.kind === 'details') {
      const [limits, practice] = await Promise.all([
        !securityIssue && account.capabilities.includes('mod_quiz_get_attempt_access_information')
          ? checkAccess(unfinished?.id)
          : undefined,
        securityIssue ? undefined : practiceAccess(context, location, quiz, access),
      ])
      const now = context.now()
      const resumeUntil = limits?.endtime || undefined
      const deadlinePassed = resumeUntil !== undefined && resumeUntil <= now
      if (unfinished && (deadlinePassed || unfinished.state === 'overdue')) {
        // The Moodle access check can finalize an attempt as a side effect.
        attempts = await ownAttempts(context, quiz.id)
        unfinished = attempts.find(active)
      }
      const issue =
        attemptIssue ?? (!limits ? 'Moodle did not expose the attempt access check.' : undefined)
      const allowed = access?.canattempt === true && !issue && accessReasons.length === 0
      const practiceIssue =
        securityIssue ??
        (practice?.allowed ? practiceAttemptIssue(limits, context.now()) : practice?.issue)
      return {
        name: moodleText(quiz.name),
        html: quizHtml(context, quiz.intro ?? ''),
        opens: quiz.timeopen || undefined,
        closes: quiz.timeclose || undefined,
        limit: quiz.timelimit,
        confirmTimeLimit,
        attemptsAllowed: quiz.attempts,
        maxGrade: quiz.grade,
        navigation: navigation ?? 'unknown',
        security,
        attemptIssue: securityIssue ?? (accessReasons.length === 0 ? issue : undefined),
        accessReasons: accessReasons.map(moodleText),
        startReasons: limits?.preventnewattemptreasons.map(moodleText) ?? [],
        practiceEligible: !practiceIssue,
        practiceIssue,
        practiceImageInput: practice?.allowed && practice.imageInput,
        canStart:
          allowed &&
          !unfinished &&
          !limits?.isfinished &&
          limits?.preventnewattemptreasons.length === 0 &&
          account.capabilities.includes('mod_quiz_start_attempt'),
        canResume: Boolean(unfinished && !deadlinePassed && !issue && allowed),
        resumeUntil: unfinished && !deadlinePassed ? resumeUntil : undefined,
        serverNow: now,
        autosaveSeconds: quiz.autosaveperiod ?? 3,
        attempts: attempts.map((attempt) => ({
          ...normalizeAttempt(attempt),
          state: active(attempt) && deadlinePassed ? 'expired' : attempt.state,
          reviewStatus:
            canReview && attempt.state === 'finished'
              ? 'pending'
              : reviewCapability === false
                ? 'denied'
                : 'unavailable',
          grade:
            attempt.state === 'finished' &&
            attempt.sumgrades !== undefined &&
            quiz.grade !== undefined &&
            quiz.sumgrades &&
            quiz.sumgrades > 0
              ? (attempt.sumgrades / quiz.sumgrades) * quiz.grade
              : undefined,
        })),
      } satisfies QuizDetails
    }

    if (command.kind === 'review') {
      if (
        !canReview ||
        !attempts.some(({ id, state }) => id === command.attemptId && state === 'finished')
      )
        throw new MoodleError('denied')
      const result = await getReview(command.attemptId, '-1')
      const questions = result.questions.map((item) => ({
        item,
        files: questionMedia(account.server, item.html, result.attempt.uniqueid, item.slot),
      }))
      context.check()
      this.resources.trackFiles(
        account.id,
        location,
        questions.flatMap(({ files }) => files),
      )
      return {
        attempt: normalizeAttempt(result.attempt),
        grade:
          result.attempt.sumgrades === undefined || result.grade == null || result.grade === ''
            ? undefined
            : String(result.grade),
        feedback: result.additionaldata.map((item) => ({
          title: moodleText(item.title),
          html: quizHtml(context, item.content),
        })),
        questions: questions.map(({ item, files }) => ({
          slot: item.slot,
          number: item.questionnumber,
          html: educationalHtml(item.html, account.server, files, context.token),
          files: files.map((file) => learningFileMetadata(file)),
          mark: item.mark,
          maximum: item.maxmark,
        })),
      }
    }

    if (command.kind !== 'start') {
      const target = attempts.find(({ id }) => id === command.attemptId)
      if (!target) throw new MoodleError('denied')
      if (command.kind === 'submit' && target.state === 'finished') return normalizeAttempt(target)
      if (!active(target)) throw new MoodleError('quiz_ended')
    }
    if (attemptIssue) throw new MoodleError('unsupported')
    if (!access?.canattempt) throw new MoodleError('denied')
    if (
      needsPassword &&
      !command.password &&
      !(
        command.kind === 'submit' &&
        attempts.some(({ id, state }) => id === command.attemptId && state === 'finished')
      )
    ) {
      throw new MoodleError('quiz_password')
    }
    const check = await checkAccess(command.kind === 'start' ? unfinished?.id : command.attemptId)
    const startingTimedAttempt =
      command.kind === 'start' && !unfinished && confirmTimeLimit !== undefined
    if (startingTimedAttempt && command.confirmedTimeLimit !== confirmTimeLimit) {
      throw new MoodleError('quiz_confirmation')
    }
    if (check.endtime && check.endtime <= context.now()) {
      const latest = (await ownAttempts(context, quiz.id)).find(
        ({ id }) => id === (command.kind === 'start' ? unfinished?.id : command.attemptId),
      )
      if (command.kind === 'submit' && latest?.state === 'finished') return normalizeAttempt(latest)
      if (
        (command.kind === 'start' && unfinished) ||
        (command.kind !== 'start' && (!latest || !active(latest))) ||
        command.kind === 'page' ||
        command.kind === 'save'
      )
        throw new MoodleError('quiz_ended')
    }
    // Moodle also reports the standard time-limit notice as preflight on a timed retake.
    if (check.ispreflightcheckrequired && !needsPassword && !startingTimedAttempt) {
      throw new MoodleError('quiz_preflight')
    }
    const end = check.endtime || undefined
    const authorization: Record<string, string> = preflight(command.password)

    if (command.kind === 'start') {
      if (unfinished) return normalizeAttempt(unfinished)
      if (
        check.isfinished ||
        check.preventnewattemptreasons.length ||
        access.preventaccessreasons.length
      )
        throw new MoodleError('denied')
      const result = await call(
        'mod_quiz_start_attempt',
        { quizid, forcenew: '0', ...authorization },
        z.object({
          attempt: z.union([rawAttempt, z.array(z.never())]),
          warnings: z.array(z.unknown()),
        }),
      )
      if (Array.isArray(result.attempt) || result.warnings.length) throw new MoodleError('denied')
      return normalizeAttempt(result.attempt)
    }

    const attempt = attempts.find(({ id }) => id === command.attemptId)
    if (!attempt) throw new MoodleError('denied')
    if (command.kind === 'submit' && attempt.state === 'finished') return normalizeAttempt(attempt)
    if (!active(attempt)) throw new MoodleError('denied')
    const fields = { attemptid: String(attempt.id), ...authorization }

    if (command.kind === 'submit') {
      const result = await call(
        'mod_quiz_process_attempt',
        {
          ...fields,
          finishattempt: '1',
          timeup: '0',
          'data[0][name]': 'slots',
          'data[0][value]': '',
        },
        z.object({ state: z.string(), warnings: z.array(z.unknown()) }),
      )
      if (result.state !== 'finished' || result.warnings.length) throw new MoodleError('server')
      this.onChanged(account.id)
      const final = (await ownAttempts(context, quiz.id)).find(({ id }) => id === attempt.id)
      if (!final || final.state !== 'finished') throw new MoodleError('response_schema')
      return normalizeAttempt(final)
    }

    if (command.kind === 'summary') {
      if (attempt.state === 'overdue' || (end && end <= context.now())) {
        return { questions: [], end, serverNow: context.now() }
      }
      const result = await call(
        'mod_quiz_get_attempt_summary',
        fields,
        z.object({
          questions: z.array(rawQuestion),
          totalunanswered: timestamp,
        }),
      )
      return {
        end,
        serverNow: context.now(),
        unanswered: result.totalunanswered,
        questions: result.questions
          .filter(({ type }) => type !== 'description')
          .map((question) => ({
            slot: question.slot,
            number: question.questionnumber,
            page: question.page,
            status: moodleText(question.status ?? ''),
            answered: questionAnswered(question.stateclass),
            prompt: moodleText(load(question.html)('.qtext').first().html()).slice(0, 400),
            flagged: question.flagged === true,
          })),
      }
    }

    if (
      attempt.state !== 'inprogress' ||
      (end && end <= context.now()) ||
      access.preventaccessreasons.length
    )
      throw new MoodleError('denied')
    const page = command.page ?? attempt.currentpage ?? 0
    const currentPage = attempt.currentpage ?? 0
    if (
      navigation === 'seq' &&
      (page < currentPage || page > currentPage + (command.kind === 'page' ? 1 : 0))
    ) {
      throw new MoodleError('denied')
    }
    const pageFields = { ...fields, page: String(page) }
    const readPage = async () => {
      const raw = await call('mod_quiz_get_attempt_data', pageFields, attemptPageSchema)
      if (raw.messages?.length || raw.attempt.preview || raw.attempt.state !== 'inprogress')
        throw new MoodleError('denied')
      const questions = raw.questions.map((question) =>
        quizQuestion(context, question, raw.attempt.uniqueid),
      )
      for (const { question } of questions) question.revision = questionRevision(question)
      return { raw, questions }
    }
    if (command.kind === 'page') {
      const viewed = await call('mod_quiz_view_attempt', pageFields, status)
      if (!viewed.status || viewed.warnings?.length) throw new MoodleError('denied')
    }
    if (
      command.kind === 'save' &&
      command.answers.some(({ practiceAi }) => practiceAi) &&
      ((navigation === 'seq' && page !== currentPage) ||
        !(await practiceAccess(context, location, quiz, access)).allowed)
    )
      throw new MoodleError('denied')
    let data = await readPage()
    if (command.kind === 'save') {
      const answers = command.answers.filter((answer) => {
        const current = data.questions.find(
          ({ question }) => question.slot === answer.slot,
        )?.question
        if (!current) throw new MoodleError('invalid_parameters')
        if (current.revision === answer.revision) return true
        if (!matchesQuizAnswer(current, answer) || answer.files?.length)
          throw new MoodleError('conflict')
        return false
      })
      if (answers.length) {
        const responses = answerFields(data.questions, answers)
        for (const answer of answers) {
          if (!answer.files?.length) continue
          const parsed = data.questions.find(({ question }) => question.slot === answer.slot)
          const limits = parsed?.question.attachments
          if (!parsed?.attachmentName || !limits || answer.files.length > limits.max)
            throw new MoodleError('denied')
          let item = 0
          const names = new Set<string>()
          for (const file of answer.files) {
            if (
              file.name !== safeFileName(file.name) ||
              names.has(file.name) ||
              !acceptedUploadType(file.name, file.mime, limits.types)
            ) {
              throw new MoodleError('invalid_parameters')
            }
            if (!file.data.byteLength || file.data.byteLength > limits.bytes)
              throw new MoodleError('file_size')
            names.add(file.name)
            item = await uploadMoodleFile(context, file, item)
          }
          responses[parsed.attachmentName] = String(item)
        }
        const payload = Object.fromEntries(
          Object.entries(responses).flatMap(([name, value], index) => [
            [`data[${index}][name]`, name],
            [`data[${index}][value]`, value],
          ]),
        )
        const saved = await call('mod_quiz_save_attempt', { ...fields, ...payload }, status)
        if (!saved.status || saved.warnings?.length) throw new MoodleError('server')
        data = await readPage()
        for (const answer of answers) {
          const actual = data.questions.find(
            ({ question }) => question.slot === answer.slot,
          )?.question
          if (!actual || !matchesQuizAnswer(actual, answer)) throw new MoodleError('conflict')
        }
      }
    }
    context.check()
    this.resources.trackFiles(
      account.id,
      location,
      data.questions.flatMap(({ files }) => files),
    )
    return {
      attempt: { ...normalizeAttempt(data.raw.attempt), page },
      page,
      next: data.raw.nextpage,
      totalPages: Math.max(
        page + 1,
        data.raw.attempt.layout?.split(',').filter((slot) => slot === '0').length ?? 0,
      ),
      end,
      serverNow: context.now(),
      questions: data.questions.map(({ question }) => question),
    } satisfies QuizPage
  }
}
