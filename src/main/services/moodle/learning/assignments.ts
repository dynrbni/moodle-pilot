import { createHash } from 'node:crypto'
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import { load } from 'cheerio'
import { z } from 'zod'
import { assignmentDraftSchema } from '../../../../shared/assignment-workspace'
import type {
  AssignmentCommand,
  AssignmentResponses,
  AssignmentWorkspace,
} from '../../../../shared/assignment-workspace'
import { maxUploadBytes } from '../../../../shared/learning'
import type { ActivityLocation, LearningFile } from '../../../../shared/learning'
import { readLocalFile, writeLocalFile } from '../../../local-file'
import { MoodleError } from '../client'
import { moodleText } from '../moodle-text'
import { flag, optionalText, remoteId, timestamp } from '../response-values'
import { acceptedUploadType, uploadMoodleFile } from './moodle-upload'
import { educationalHtml, rawFile, registerFiles, safeFileName } from './resource-files'
import type { LearningResources } from './resources'
import type { LearningContext, LearningSession } from './session'

const rawFiles = z.array(rawFile).nullish()
const assignments = z.object({
  courses: z.array(
    z.object({
      assignments: z.array(
        z.object({
          id: remoteId,
          cmid: remoteId,
          course: remoteId,
          intro: optionalText,
          activity: optionalText,
          introfiles: rawFiles,
          introattachments: rawFiles,
          activityattachments: rawFiles,
          submissiondrafts: flag,
          nosubmissions: flag,
          teamsubmission: flag,
          requiresubmissionstatement: flag,
          submissionstatement: optionalText,
          allowsubmissionsfromdate: timestamp,
          duedate: timestamp,
          cutoffdate: timestamp,
          timelimit: timestamp,
          configs: z
            .array(
              z.object({
                plugin: z.string(),
                subtype: z.string(),
                name: z.string(),
                value: z.union([z.string(), z.number(), z.boolean()]).transform(String),
              }),
            )
            .optional(),
        }),
      ),
    }),
  ),
})
const plugins = z
  .array(
    z.object({
      type: z.string(),
      fileareas: z.array(z.object({ files: rawFiles })).nullish(),
      editorfields: z
        .array(z.object({ name: z.string(), text: optionalText, format: timestamp }))
        .nullish(),
    }),
  )
  .nullish()
const submission = z
  .object({ status: optionalText, timemodified: timestamp, attemptnumber: timestamp, plugins })
  .nullish()
const submissionStatus = z.object({
  lastattempt: z
    .object({
      submission,
      teamsubmission: submission,
      extensionduedate: timestamp,
      canedit: flag,
      cansubmit: flag,
      locked: flag,
      submissionsenabled: flag,
      graded: flag,
      gradingstatus: optionalText,
    })
    .nullish(),
  feedback: z.object({ gradefordisplay: optionalText, plugins }).nullish(),
})
const warnings = z.array(z.unknown())

function pluginFiles(source: z.infer<typeof plugins>) {
  return (
    source?.flatMap((plugin) => plugin.fileareas?.flatMap((area) => area.files ?? []) ?? []) ?? []
  )
}

function safeDraftHtml(text: string) {
  const $ = load(text, {}, false)
  $('script, style, iframe, object, embed, form, input, button, link, base, meta, svg').remove()
  for (const element of $('*').toArray()) {
    if (!('attribs' in element)) continue
    for (const attr of Object.keys(element.attribs)) $(element).removeAttr(attr)
  }
  return $.html()
}

function plainFiles(files: ReturnType<typeof registerFiles>): LearningFile[] {
  return files.map(({ id, name, path, mime, size, modified }) => ({
    id,
    name,
    path,
    mime,
    size,
    modified,
    cached: false,
  }))
}

export class NativeAssignments {
  private readonly root: string
  private readonly busy = new Set<string>()
  private readonly requests = new Map<string, { account: string; controller: AbortController }>()

  constructor(
    private readonly session: LearningSession,
    private readonly resources: LearningResources,
    private readonly onChanged: () => void,
    directory = app.getPath('userData'),
  ) {
    this.root = join(directory, 'learning-drafts')
  }

  clear(account: string) {
    rmSync(join(this.root, account), { recursive: true, force: true })
  }

  cancel(account: string, requestId: string) {
    const request = this.requests.get(requestId)
    if (request?.account === account) request.controller.abort()
  }

  async execute(
    account: string,
    location: ActivityLocation,
    command: AssignmentCommand,
    progress: (id: string, received: number, total: number) => void,
  ): Promise<AssignmentResponses[keyof AssignmentResponses]> {
    this.session.requireActive(account)
    const directory = join(this.root, account)
    const path = join(directory, `${location.courseId}-${location.moduleId}.json`)
    if (command.kind === 'read-draft' || command.kind === 'write-draft') {
      this.session.requireConnected(account)
      if (command.kind === 'read-draft') return readLocalFile(path, assignmentDraftSchema) ?? null
      if (!command.draft) rmSync(path, { force: true })
      else {
        mkdirSync(directory, { recursive: true, mode: 0o700 })
        writeLocalFile(path, command.draft)
      }
      return true
    }
    const key = `${account}:${location.courseId}:${location.moduleId}`
    const exclusive = command.kind !== 'details'
    if (exclusive && this.busy.has(key)) throw new MoodleError('conflict')
    if (exclusive) this.busy.add(key)
    const controller = new AbortController()
    if (command.kind === 'save') this.requests.set(command.requestId, { account, controller })
    try {
      return await this.session.run(
        account,
        async (context) => {
          const { id, detail } = await this.read(context, location)
          if (command.kind === 'details') return detail
          if (command.kind === 'submit' && detail.status === 'submitted') return detail
          if (detail.revision !== command.revision) throw new MoodleError('conflict')
          if (
            detail.statementRequired &&
            (command.kind === 'submit' || !detail.draftWorkflow) &&
            (!detail.statement || !command.accepted)
          )
            throw new MoodleError('denied')
          if (command.kind === 'submit') {
            if (!detail.canSubmit) throw new MoodleError('denied')
            const errors = await context.call(
              'mod_assign_submit_for_grading',
              {
                assignmentid: String(id),
                acceptsubmissionstatement: command.accepted ? '1' : '0',
              },
              warnings,
            )
            if (errors.length) throw new MoodleError('server')
          } else {
            if (!detail.canSave) throw new MoodleError('denied')
            const total = command.files.reduce((sum, file) => sum + file.data.byteLength, 0)
            const upload = detail.upload
            if (!command.draft && !command.files.length) throw new MoodleError('invalid_parameters')
            if (command.draft && (!detail.onlineText || command.draft.revision !== detail.revision))
              throw new MoodleError('conflict')
            if (command.files.length && (!upload || command.files.length > upload.count))
              throw new MoodleError('denied')
            const names = new Set<string>()
            for (const file of command.files) {
              if (
                file.name !== safeFileName(file.name) ||
                names.has(file.name) ||
                !acceptedUploadType(file.name, file.mime, upload?.types ?? [])
              )
                throw new MoodleError('invalid_parameters')
              if (file.data.byteLength === 0 || file.data.byteLength > (upload?.bytes ?? 0))
                throw new MoodleError('file_size')
              names.add(file.name)
            }
            const fields: Record<string, string> = { assignmentid: String(id) }
            if (detail.onlineText) {
              const current = command.draft ?? detail.submission
              const format = current?.format ?? 2
              const content = current?.text ?? ''
              const text = format === 1 ? safeDraftHtml(content) : content
              const plain = format === 1 ? moodleText(text) : text
              if (
                detail.wordLimit &&
                plain.trim().split(/\s+/u).filter(Boolean).length > detail.wordLimit
              )
                throw new MoodleError('invalid_parameters')
              if (!plain.trim() && !command.files.length)
                throw new MoodleError('invalid_parameters')
              fields['plugindata[onlinetext_editor][text]'] = text
              fields['plugindata[onlinetext_editor][format]'] = String(format)
              fields['plugindata[onlinetext_editor][itemid]'] = '0'
            }
            let item = 0
            let received = 0
            for (const file of command.files) {
              progress(command.requestId, received, total)
              item = await uploadMoodleFile(context, file, item)
              received += file.data.byteLength
              progress(command.requestId, received, total)
            }
            if (item) {
              fields['plugindata[files_filemanager]'] = String(item)
              const latest = await this.read(context, location)
              if (latest.detail.revision !== detail.revision || !latest.detail.canSave)
                throw new MoodleError('conflict')
            }
            context.check()
            const errors = await context.call('mod_assign_save_submission', fields, warnings)
            if (errors.length) throw new MoodleError('server')
          }
          this.onChanged()
          const final = (await this.read(context, location)).detail
          if (command.kind === 'submit' || !detail.draftWorkflow) {
            if (final.status !== 'submitted') throw new MoodleError('response_schema')
          } else if (final.status !== 'draft') throw new MoodleError('response_schema')
          if (
            command.kind === 'save' &&
            command.files.some(
              (file) => !final.submissionFiles.some(({ name }) => file.name === name),
            )
          ) {
            throw new MoodleError('response_schema')
          }
          context.check()
          rmSync(path, { force: true })
          return final
        },
        controller.signal,
      )
    } finally {
      if (exclusive) this.busy.delete(key)
      if (command.kind === 'save') this.requests.delete(command.requestId)
    }
  }

  private async read(context: LearningContext, location: ActivityLocation) {
    const { call, account, token } = context
    const response = await call(
      'mod_assign_get_assignments',
      { 'courseids[0]': String(location.courseId) },
      assignments,
    )
    const assignment = response.courses
      .flatMap((course) => course.assignments)
      .find(({ cmid, course }) => cmid === location.moduleId && course === location.courseId)
    if (!assignment) throw new MoodleError('denied')
    const supportedStatus = account.capabilities.includes('mod_assign_get_submission_status')
    const current = supportedStatus
      ? await call(
          'mod_assign_get_submission_status',
          {
            assignid: String(assignment.id),
          },
          submissionStatus,
        )
      : undefined
    const last = current?.lastattempt
    const existing = last?.teamsubmission ?? last?.submission
    const teacher = registerFiles(account.server, [
      ...(assignment.introfiles ?? []),
      ...(assignment.introattachments ?? []),
      ...(assignment.activityattachments ?? []),
    ])
    const submitted = registerFiles(account.server, pluginFiles(existing?.plugins))
    const feedback = registerFiles(account.server, pluginFiles(current?.feedback?.plugins))
    this.resources.trackFiles(account.id, location, [...teacher, ...submitted, ...feedback])
    const render = (html: string) =>
      educationalHtml(html, account.server, [...teacher, ...submitted, ...feedback], token)
    const cfg = assignment.configs?.filter((record) => record.subtype === 'assignsubmission') ?? []
    const config = (plugin: string, name: string) =>
      cfg.find((item) => item.plugin === plugin && item.name === name)?.value
    const numeric = (plugin: string, name: string) => Number(config(plugin, name)) || undefined
    const onlineText =
      cfg.some(({ plugin }) => plugin === 'onlinetext') && config('onlinetext', 'enabled') !== '0'
    const count = numeric('file', 'maxfilesubmissions')
    const bytes = numeric('file', 'maxsubmissionsizebytes')
    const types = (config('file', 'filetypeslist') ?? '')
      .toLowerCase()
      .split(/[\s,;]+/)
      .filter(Boolean)
    const upload =
      count && config('file', 'enabled') !== '0' && account.uploadFiles !== false
        ? {
            count: Math.min(count, 20),
            bytes: Math.min(
              bytes ?? maxUploadBytes,
              account.maxUploadBytes || maxUploadBytes,
              maxUploadBytes,
            ),
            types,
          }
        : undefined
    const statement = assignment.submissionstatement
      ? render(assignment.submissionstatement)
      : undefined
    const issue = !supportedStatus
      ? 'Moodle did not expose the submission status function.'
      : assignment.timelimit
        ? 'Timed assignments require an additional Moodle start workflow.'
        : assignment.teamsubmission
          ? 'Group submissions require Moodle’s group workflow.'
          : assignment.requiresubmissionstatement && !statement
            ? 'Moodle did not provide the required submission statement.'
            : cfg.some(
                  ({ plugin, name, value }) =>
                    name === 'enabled' &&
                    value === '1' &&
                    !['file', 'onlinetext', 'comments'].includes(plugin),
                )
              ? 'This assignment requires a submission plugin unavailable in MoodlePilot.'
              : undefined
    const editor = existing?.plugins
      ?.find(({ type }) => type === 'onlinetext')
      ?.editorfields?.find(({ name }) => name === 'onlinetext')
    const format =
      editor?.format === 0 || editor?.format === 1 || editor?.format === 4 ? editor.format : 2
    const text = editor?.text?.replaceAll(token, '[redacted]')
    const revision = createHash('sha256')
      .update(
        JSON.stringify([
          existing?.attemptnumber,
          existing?.status,
          existing?.timemodified,
          text,
          submitted.map(({ id, modified }) => [id, modified]),
        ]),
      )
      .digest('hex')
    const editable =
      !issue && !assignment.nosubmissions && last?.submissionsenabled === true && !last.locked
    const detail: AssignmentWorkspace = {
      html: render([assignment.intro, assignment.activity].filter(Boolean).join('\n')),
      statement,
      statementRequired: assignment.requiresubmissionstatement === true,
      opens: assignment.allowsubmissionsfromdate || undefined,
      due: assignment.duedate || undefined,
      cutoff: assignment.cutoffdate || undefined,
      extension: last?.extensionduedate || undefined,
      status: existing?.status || (last?.graded ? 'graded' : 'new'),
      grading: last?.gradingstatus,
      grade: current?.feedback?.gradefordisplay
        ? moodleText(current.feedback.gradefordisplay)
        : undefined,
      feedback:
        current?.feedback?.plugins?.flatMap(
          (plugin) =>
            plugin.editorfields?.map(({ text }) => render(text ?? '')).filter(Boolean) ?? [],
        ) ?? [],
      teacherFiles: plainFiles(teacher),
      submissionFiles: plainFiles(submitted),
      feedbackFiles: plainFiles(feedback),
      submission:
        text === undefined
          ? undefined
          : { text: format === 1 ? safeDraftHtml(text) : text, format },
      revision,
      canSave:
        editable &&
        last.canedit === true &&
        (onlineText || Boolean(upload)) &&
        account.capabilities.includes('mod_assign_save_submission'),
      canSubmit:
        editable &&
        last.cansubmit === true &&
        assignment.submissiondrafts === true &&
        existing?.status === 'draft' &&
        account.capabilities.includes('mod_assign_submit_for_grading'),
      draftWorkflow: assignment.submissiondrafts === true,
      onlineText,
      wordLimit:
        config('onlinetext', 'wordlimitenabled') === '1'
          ? numeric('onlinetext', 'wordlimit')
          : undefined,
      upload,
      restriction: issue,
    }
    return { id: assignment.id, detail }
  }
}
