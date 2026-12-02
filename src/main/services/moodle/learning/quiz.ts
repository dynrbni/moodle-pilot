import { load } from 'cheerio'
import { z } from 'zod'
import type { ActivityLocation } from '../../../../shared/learning'
import type {
  NativeAttempt,
  QuizCommand,
  QuizDetails,
  QuizPage,
  QuizResponses,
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
} from './resource-files'
import {
  answerFields,
  matchesQuizAnswer,
  questionAnswered,
  questionRevision,
  quizQuestion,
  rawQuestion,
} from './quiz-questions'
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
      reviewattempt: timestamp,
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
const reviewOption = z.object({
  name: z.string(),
  value: z.union([z.string(), z.number(), z.boolean()]).nullish(),
})
const combinedReviewSchema = z.object({
  someoptions: z.array(reviewOption),
  alloptions: z.array(reviewOption),
})

function combinedAttemptReview(options: z.infer<typeof reviewOption>[] | undefined) {
  return options?.find(({ name }) => name === 'attempt')?.value
}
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
  const secureWindow = secureRule && (!browserSecurity || browserSecurity === 'securewindow')
  const knownRules = rules.every(
    (rule) => coreRules.has(rule) || (secureWindow && rule === 'quizaccess_securewindow'),
  )
  if (!knownRules || (!secureWindow && browserSecurity && browserSecurity !== '-')) {
    return { browser: 'unsupported', passwordRequired }
  }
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

function attemptReviewAllowed(
  mask: number,
  finished: number,
  closes: number | undefined,
  now: number,
) {
  const reviewPeriod = closes && now >= closes ? 0x00010 : now < finished + 120 ? 0x01000 : 0x00100
  return (mask & reviewPeriod) !== 0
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

export class NativeQuizzes {
  private readonly busy = new Set<string>()

  constructor(
    private readonly session: LearningSession,
    private readonly resources: LearningResources,
    private readonly onChanged: (account: string) => void,
  ) {}

  async execute(
    account: string,
    location: ActivityLocation,
    command: QuizCommand,
    isFullscreen: () => Promise<boolean>,
  ) {
    const lock = `${account}:${location.courseId}:${location.moduleId}`
    const exclusive = command.kind !== 'details' && command.kind !== 'review'
    if (exclusive && this.busy.has(lock)) throw new MoodleError('conflict')
    if (exclusive) this.busy.add(lock)
    const deadline = ['details', 'page', 'summary', 'review'].includes(command.kind)
      ? AbortSignal.timeout(45_000)
      : undefined
    try {
      return await this.session.run(
        account,
        (context) => this.run(context, location, command, isFullscreen),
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
    isFullscreen: () => Promise<boolean>,
  ): Promise<QuizResponses[keyof QuizResponses]> {
    const { account } = context
    let requireFullscreen = false
    const call: LearningContext['call'] = async (method, fields, schema) => {
      if (requireFullscreen && !(await isFullscreen())) throw new MoodleError('quiz_fullscreen')
      return context.call(method, fields, schema)
    }
    const { quizzes } = await call(
      'mod_quiz_get_quizzes_by_courses',
      { 'courseids[0]': String(location.courseId) },
      quizSchema,
    )
    const quiz = quizzes.find(({ coursemodule }) => coursemodule === location.moduleId)
    if (!quiz) throw new MoodleError('denied')
    const quizid = String(quiz.id)
    const [access, attempts] = await Promise.all([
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
    const unfinished = attempts.find(active)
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
    const canReview =
      access?.canreviewmyattempts === true &&
      account.capabilities.includes('mod_quiz_get_attempt_review')
    const checkAccess = (attemptid?: number) =>
      call(
        'mod_quiz_get_attempt_access_information',
        {
          quizid,
          ...(attemptid ? { attemptid: String(attemptid) } : {}),
        },
        attemptAccessSchema,
      )

    if (command.kind === 'details') {
      const [limits, reviewOptions] = await Promise.all([
        !securityIssue && account.capabilities.includes('mod_quiz_get_attempt_access_information')
          ? checkAccess(unfinished?.id)
          : undefined,
        canReview &&
        quiz.reviewattempt === undefined &&
        attempts.some(({ state }) => state === 'finished') &&
        account.capabilities.includes('mod_quiz_get_combined_review_options')
          ? call('mod_quiz_get_combined_review_options', { quizid }, combinedReviewSchema).catch(
              () => undefined,
            )
          : undefined,
      ])
      const someReview = combinedAttemptReview(reviewOptions?.someoptions)
      const allReview = combinedAttemptReview(reviewOptions?.alloptions)
      const issue =
        attemptIssue ?? (!limits ? 'Moodle did not expose the attempt access check.' : undefined)
      const allowed = access?.canattempt === true && !issue && accessReasons.length === 0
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
        canStart:
          allowed &&
          !unfinished &&
          !limits?.isfinished &&
          limits?.preventnewattemptreasons.length === 0 &&
          account.capabilities.includes('mod_quiz_start_attempt'),
        canResume: Boolean(unfinished && !issue && (allowed || unfinished.state === 'overdue')),
        canReview,
        autosaveSeconds: quiz.autosaveperiod ?? 3,
        attempts: attempts.map((attempt) => ({
          ...normalizeAttempt(attempt),
          reviewAllowed:
            attempt.state !== 'finished' || !canReview
              ? false
              : quiz.reviewattempt !== undefined && attempt.timefinish
                ? attemptReviewAllowed(
                    quiz.reviewattempt,
                    attempt.timefinish,
                    quiz.timeclose,
                    context.now(),
                  )
                : someReview === false || someReview === 0 || someReview === '0'
                  ? false
                  : allReview === true || allReview === 1 || allReview === '1'
                    ? true
                    : undefined,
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
      const result = await call(
        'mod_quiz_get_attempt_review',
        { attemptid: String(command.attemptId), page: '-1' },
        reviewSchema,
      )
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

    if (attemptIssue) throw new MoodleError('unsupported')
    if (!access?.canattempt) throw new MoodleError('denied')
    requireFullscreen = security.browser === 'secure-window'
    if (requireFullscreen && !(await isFullscreen())) throw new MoodleError('quiz_fullscreen')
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
