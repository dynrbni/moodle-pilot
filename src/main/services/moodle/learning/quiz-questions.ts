import { createHash } from 'node:crypto'
import { load } from 'cheerio'
import { z } from 'zod'
import { maxUploadBytes } from '../../../../shared/learning'
import type { NativeQuestion, QuestionControl } from '../../../../shared/quiz-workspace'
import { MoodleError } from '../client'
import { decimal, flag, optionalText, remoteId, timestamp } from '../response-values'
import {
  educationalHtml,
  learningFileMetadata,
  questionMedia,
  rawFile,
  registerFiles,
  type StoredFile,
} from './resource-files'
import type { LearningContext } from './session'

export const rawQuestion = z.object({
  slot: remoteId,
  page: z.int().nonnegative(),
  questionnumber: z.union([z.string(), z.number()]).transform(String),
  type: z.string(),
  html: z.string(),
  flagged: flag,
  status: optionalText,
  stateclass: optionalText,
  mark: optionalText,
  maxmark: decimal,
  sequencecheck: timestamp,
  lastactiontime: timestamp,
  blockedbyprevious: flag,
  settings: optionalText,
  responsefileareas: z
    .array(z.object({ area: z.string(), files: z.array(rawFile).nullish() }))
    .nullish(),
})

const supported = new Set([
  'multichoice',
  'truefalse',
  'shortanswer',
  'essay',
  'numerical',
  'match',
  'gapselect',
  'description',
])

const essaySettings = z.object({
  attachments: timestamp,
  attachmentsrequired: timestamp,
  maxbytes: timestamp,
  filetypeslist: z.union([z.string(), z.array(z.string())]).nullish(),
  responseformat: optionalText,
})

export interface ParsedQuestion {
  question: NativeQuestion
  sequence?: { name: string; value: string }
  flagName?: string
  fixed: Record<string, string>
  files: StoredFile[]
  attachmentName?: string
}

export function quizQuestion(
  context: LearningContext,
  raw: z.infer<typeof rawQuestion>,
  usage: number | undefined,
): ParsedQuestion {
  const $ = load(raw.html.replaceAll(context.token, '[redacted]'), {}, false)
  const existingFiles = registerFiles(
    context.account.server,
    raw.responsefileareas?.flatMap(({ files }) => files ?? []) ?? [],
  )
  const files = questionMedia(context.account.server, raw.html, usage, raw.slot).concat(
    existingFiles,
  )
  const render = (html: string) =>
    educationalHtml(html, context.account.server, files, context.token)
  const prompt = $('.qtext').first()
  const html = render(prompt.html() ?? $('.formulation').first().html() ?? '')
  const question: NativeQuestion = {
    slot: raw.slot,
    number: raw.questionnumber,
    type: raw.type,
    html,
    flagged: raw.flagged === true,
    answered: questionAnswered(raw.stateclass),
    revision: '',
    status: raw.status,
    controls: [],
    values: {},
    files: files.map((file) => learningFileMetadata(file)),
  }
  const result: ParsedQuestion = { question, files, fixed: {} }
  if (raw.blockedbyprevious) {
    question.unsupported =
      'Moodle requires a previous question before this response becomes available.'
    return result
  }
  if (raw.type === 'description') return result
  const sequences = $('input[type="hidden"]')
    .toArray()
    .flatMap((el) => {
      const name = $(el).attr('name')
      const value = $(el).attr('value')
      return name &&
        value &&
        new RegExp(`^q\\d+:${raw.slot}_:sequencecheck$`).test(name) &&
        /^\d+$/.test(value)
        ? [{ name, value }]
        : []
    })
  const sequence = sequences.length === 1 ? sequences[0] : undefined
  if (
    !supported.has(raw.type) ||
    !sequence ||
    (raw.sequencecheck !== undefined && Number(sequence.value) !== raw.sequencecheck)
  ) {
    question.unsupported = 'Moodle did not provide a supported response form for this question.'
    return result
  }

  const prefix = sequence.name.slice(0, -':sequencecheck'.length)
  result.sequence = sequence
  result.flagName = $('input')
    .toArray()
    .some((el) => $(el).attr('name') === prefix + ':flagged')
    ? prefix + ':flagged'
    : undefined
  const fields = $('input[name], select[name], textarea[name]')
    .toArray()
    .filter((el) => {
      const name = $(el).attr('name') ?? ''
      return name.startsWith(prefix) && /^[a-zA-Z0-9_]+$/.test(name.slice(prefix.length))
    })
  question.flaggable = Boolean(result.flagName)
  const attachment = fields.find((el) => $(el).attr('name') === prefix + 'attachments')
  if (attachment && raw.type === 'essay') {
    let settings: z.infer<typeof essaySettings> | undefined
    try {
      settings = essaySettings.parse(JSON.parse(raw.settings ?? '{}'))
    } catch {
      // Missing limits must not lead to unbounded uploads.
    }
    const max = settings?.attachments
    const name = $(attachment).attr('name')
    const value = $(attachment).attr('value')
    if (
      !name ||
      !value ||
      !/^\d+$/.test(value) ||
      !max ||
      max < -1 ||
      (context.account.uploadFiles === false && Boolean(settings?.attachmentsrequired))
    ) {
      question.unsupported = 'Moodle did not expose a supported attachment workflow for this essay.'
      return result
    }
    result.attachmentName = name
    result.fixed[name] = value
    const types = settings?.filetypeslist
    if (context.account.uploadFiles !== false) {
      question.attachments = {
        max: max === -1 ? 8 : Math.min(max, 8),
        bytes: Math.min(
          settings?.maxbytes || maxUploadBytes,
          context.account.maxUploadBytes || maxUploadBytes,
          maxUploadBytes,
        ),
        types: (Array.isArray(types) ? types : (types ?? '').split(/[\s,;]+/))
          .map((type) => type.toLowerCase())
          .filter(Boolean),
        existing: existingFiles.map((file) => learningFileMetadata(file)),
      }
    }
  }
  const inlineDraft = $('input[type="hidden"]')
    .toArray()
    .find((el) => $(el).attr('name') === prefix + 'answer:itemid')
  if (inlineDraft) {
    const name = $(inlineDraft).attr('name')
    const value = $(inlineDraft).attr('value')
    if (name && value && /^\d+$/.test(value)) result.fixed[name] = value
  }
  const controls = new Map<string, QuestionControl>()
  for (const el of fields) {
    const field = $(el)
    const name = field.attr('name')
    if (!name || field.is('[disabled], [readonly]')) continue
    const value = field.attr('value') ?? ''
    const type = field.attr('type')
    const labelFor = field.attr('id')
    const label =
      (labelFor
        ? $('label')
            .filter((_index, item) => $(item).attr('for') === labelFor)
            .first()
            .html()
        : undefined) ??
      field.attr('aria-label') ??
      field.parent().find('.flex-fill').first().html() ??
      ''
    const readable = load(label, {}, false).text().trim()
    if (type === 'hidden') {
      if (name.endsWith('answerformat') && /^[0124]$/.test(value)) result.fixed[name] = value
      continue
    }
    if (type === 'radio') {
      const existing = controls.get(name)
      if (!existing) controls.set(name, { kind: 'radio', name, options: [] })
      const control = controls.get(name)
      if (control?.kind === 'radio') {
        if (field.closest('.qtype_multichoice_clearchoice').length) {
          control.clearChoice = { value, label: readable || 'Clear my choice' }
        } else {
          control.options.push({ value, html: render(label) })
        }
      }
      if (field.is('[checked]')) question.values[name] = value
      continue
    }
    if (type === 'checkbox') {
      const unchecked = fields.find(
        (other) => $(other).attr('type') === 'hidden' && $(other).attr('name') === name,
      )
      const cleared = unchecked ? ($(unchecked).attr('value') ?? '0') : '0'
      controls.set(name, {
        kind: 'checkbox',
        name,
        label: render(label),
        value,
        unchecked: cleared,
      })
      question.values[name] = field.is('[checked]') ? value : cleared
      continue
    }
    if (field.is('select') && !field.is('[multiple]')) {
      const options = field
        .find('option')
        .toArray()
        .map((option) => ({
          value: $(option).attr('value') ?? $(option).text(),
          html: $(option).text(),
        }))
      const chosen = field.find('option[selected]').first()
      question.values[name] = chosen.length
        ? (chosen.attr('value') ?? chosen.text())
        : (options[0]?.value ?? '')
      controls.set(name, { kind: 'select', name, options, label: readable })
      continue
    }
    if (field.is('textarea')) {
      const format = fields.find((other) => $(other).attr('name') === name + 'format')
      controls.set(name, {
        kind: 'essay',
        name,
        label: readable,
        format: format
          ? ($(format).attr('value') ??
            $(format).find('option[selected]').attr('value') ??
            $(format).find('option').first().attr('value'))
          : undefined,
      })
      question.values[name] = field.text()
      continue
    }
    if (type === 'text' || type === 'number' || type === undefined) {
      controls.set(name, { kind: 'text', name, label: readable })
      question.values[name] = value
    }
  }
  question.controls = [...controls.values()]
  if (raw.type === 'gapselect') {
    const blanks = prompt.find('select[name]').toArray()
    for (const [index, select] of blanks.entries()) {
      const control = controls.get($(select).attr('name') ?? '')
      const label = `Blank ${index + 1}`
      if (control?.kind === 'select') control.label = label
      const container = $(select).closest('.control')
      const placeholder = container.length ? container : $(select)
      placeholder.replaceWith(`[${label}]`)
    }
    question.html = render(prompt.html() ?? '')
  }
  if (question.controls.length === 0 && !question.attachments)
    question.unsupported = 'Moodle did not expose editable answers for this question.'
  return result
}

export function questionAnswered(state: string | undefined) {
  if (state === 'answersaved' || state === 'complete') return true
  if (state === 'notyetanswered' || state === 'invalidanswer') return false
}

function comparableValue(question: NativeQuestion, name: string, value = '') {
  const control = question.controls.find((item) => item.name === name)
  if (control?.kind === 'radio' && value === control.clearChoice?.value) return ''
  return value.replaceAll('\r\n', '\n')
}

export function questionRevision(question: NativeQuestion) {
  return createHash('sha256')
    .update(
      JSON.stringify([
        question.slot,
        question.flagged,
        Object.keys(question.values)
          .sort()
          .flatMap((name) => {
            const value = comparableValue(question, name, question.values[name])
            return value ? [[name, value]] : []
          }),
        question.attachments?.existing.map(({ id, modified }) => [id, modified]),
      ]),
    )
    .digest('hex')
}

export function matchesQuizAnswer(
  question: NativeQuestion,
  answer: { flagged?: boolean; values: Record<string, string>; files?: { name: string }[] },
) {
  return (
    (answer.flagged === undefined || answer.flagged === question.flagged) &&
    !answer.files?.some(
      (file) => !question.attachments?.existing.some(({ name }) => name === file.name),
    ) &&
    Object.entries(answer.values).every(
      ([name, value]) =>
        comparableValue(question, name, question.values[name]) ===
        comparableValue(question, name, value),
    )
  )
}

export function answerFields(
  questions: ParsedQuestion[],
  answers: { slot: number; flagged?: boolean; values: Record<string, string> }[],
) {
  const fields: Record<string, string> = {}
  const slots = new Set<number>()
  for (const answer of answers) {
    const parsed = questions.find(({ question }) => question.slot === answer.slot)
    if (!parsed || slots.has(answer.slot)) throw new MoodleError('invalid_parameters')
    const { question, sequence, flagName, fixed } = parsed
    if (question.unsupported || !sequence) throw new MoodleError('unsupported')
    slots.add(answer.slot)
    Object.assign(fields, fixed, { [sequence.name]: sequence.value })
    if (flagName && answer.flagged !== undefined) fields[flagName] = answer.flagged ? '1' : '0'
    for (const name of Object.keys(answer.values)) {
      if (!question.controls.some((control) => name === control.name))
        throw new MoodleError('invalid_parameters')
    }
    for (const control of question.controls) {
      const value = answer.values[control.name] ?? question.values[control.name]
      if (value === undefined) continue
      if (
        (control.kind === 'radio' || control.kind === 'select') &&
        !control.options.some((option) => option.value === value) &&
        !(control.kind === 'radio' && control.clearChoice?.value === value)
      )
        throw new MoodleError('invalid_parameters')
      if (control.kind === 'checkbox' && ![control.value, control.unchecked].includes(value))
        throw new MoodleError('invalid_parameters')
      fields[control.name] = value
    }
  }
  fields.slots = [...slots].join(',')
  return fields
}
