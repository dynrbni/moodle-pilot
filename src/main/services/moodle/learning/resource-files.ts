import { createHash } from 'node:crypto'
import { load } from 'cheerio'
import { z } from 'zod'
import type { ActivityLocation, BookChapter, LearningActivity } from '../../../../shared/learning'
import { MoodleError } from '../client'
import { moodleText } from '../moodle-text'
import { flag, optionalText, remoteId, timestamp } from '../response-values'
import type { LearningContext } from './session'

export const rawFile = z.object({
  type: optionalText,
  filename: optionalText,
  filepath: optionalText,
  fileurl: optionalText,
  mimetype: optionalText,
  filesize: timestamp,
  timemodified: timestamp,
  content: optionalText,
  isexternalfile: flag,
})

const moduleSchema = z.object({
  id: remoteId,
  instance: remoteId.optional(),
  modname: z.string(),
  name: z.string(),
  description: optionalText,
  uservisible: flag,
  completion: timestamp,
  contents: z.array(rawFile).nullish(),
})
const sectionsSchema = z.array(
  z.object({
    name: z.string(),
    uservisible: flag,
    modules: z.array(moduleSchema),
  }),
)

export const storedFile = z.object({
  id: z.string().regex(/^[a-f0-9]{64}$/),
  name: z.string(),
  path: z.string(),
  mime: z.string().optional(),
  size: z.int().nonnegative().optional(),
  modified: z.int().optional(),
  url: z.string(),
})
export type StoredFile = z.infer<typeof storedFile>

export interface ResourceManifest extends Omit<LearningActivity, 'files' | 'offline'> {
  files: StoredFile[]
  updated: number
}

export const manifestSchema = z.object({
  courseId: remoteId,
  moduleId: z.int().nonnegative(),
  instanceId: remoteId.optional(),
  tracking: timestamp,
  type: z.string(),
  name: z.string(),
  section: z.string(),
  html: z.string().optional(),
  files: z.array(storedFile),
  chapters: z
    .array(z.object({ fileId: z.string(), title: z.string(), depth: z.number() }))
    .optional(),
  updated: z.number(),
})

export function moodleFileUrl(base: string, raw: string): URL | undefined {
  try {
    const url = new URL(raw, base + '/')
    const site = new URL(base)
    if (url.origin !== site.origin || url.username || url.password) return
    const path = url.pathname.slice(site.pathname.replace(/\/$/, '').length)
    const match = /^\/(?:webservice\/)?pluginfile\.php(?=\/|$)/.exec(path)
    if (!url.pathname.startsWith(site.pathname.replace(/\/$/, '') + '/') || !match) return
    url.pathname =
      site.pathname.replace(/\/$/, '') + '/webservice/pluginfile.php' + path.slice(match[0].length)
    const file = url.pathname.endsWith('.php') ? url.searchParams.get('file') : null
    if (url.pathname.endsWith('.php') && !file?.startsWith('/')) return
    url.search = ''
    if (file) url.searchParams.set('file', file)
    url.hash = ''
    return url
  } catch {
    return undefined
  }
}

export function safeFileName(name: string) {
  return (
    name
      .replace(/[<>:"/\\|?*]/g, '_')
      .replace(/\p{Cc}/gu, '_')
      .replace(/^\.+/, '')
      .trim()
      .slice(0, 240) || 'attachment'
  )
}

export function registerFiles(base: string, source: z.infer<typeof rawFile>[]): StoredFile[] {
  const files = new Map<string, StoredFile>()
  for (const entry of source) {
    if (
      !entry.fileurl ||
      !entry.filename ||
      entry.isexternalfile ||
      (entry.type && entry.type !== 'file')
    )
      continue
    const url = moodleFileUrl(base, entry.fileurl)
    if (!url) continue
    const id = createHash('sha256').update(url.href).digest('hex')
    if (!files.has(id))
      files.set(id, {
        id,
        name: safeFileName(entry.filename),
        path: entry.filepath ?? '/',
        mime: entry.mimetype,
        size: entry.filesize && entry.filesize > 0 ? entry.filesize : undefined,
        modified: entry.timemodified,
        url: url.href,
      })
  }
  return [...files.values()]
}

export function learningFileMetadata(file: StoredFile, cached = false) {
  const { id, name, path, mime, size, modified } = file
  return { id, name, path, mime, size, modified, cached }
}

export function questionMedia(base: string, html: string, usage: number | undefined, slot: number) {
  if (!usage) return []
  const $ = load(html, {}, false)
  return registerFiles(
    base,
    $('img[src], audio[src], video[src], source[src]')
      .toArray()
      .flatMap((entry) => {
        const src = $(entry).attr('src')
        const url = src && moodleFileUrl(base, src)
        if (!url) return []
        const path = (
          url.searchParams.get('file') ??
          url.pathname.split('/pluginfile.php')[1] ??
          ''
        ).split('/')
        if (
          path.length < 8 ||
          !/^(question|qtype_[a-z0-9_]+)$/.test(path[2] ?? '') ||
          Number(path[4]) !== usage ||
          Number(path[5]) !== slot
        )
          return []
        try {
          return [
            rawFile.parse({ fileurl: url.href, filename: decodeURIComponent(path.at(-1) ?? '') }),
          ]
        } catch {
          return []
        }
      }),
  )
}

export function educationalHtml(
  html: string,
  base: string,
  files: StoredFile[],
  token: string,
  relativePath?: string,
) {
  const $ = load(html.replaceAll(token, '[redacted]'), {}, false)
  $(
    'script, iframe, object, embed, form, base, meta, link, style, svg, input, button, textarea, select',
  ).remove()
  $('[data-learning-file], [data-learning-module]')
    .removeAttr('data-learning-file')
    .removeAttr('data-learning-module')
  const byUrl = new Map(files.map((file) => [file.url, file.id]))
  const byPath = new Map(files.map((file) => [file.path + file.name, file.id]))
  for (const element of $('[src], [href], [srcset], [poster]').toArray()) {
    const node = $(element)
    const source = node.attr('src') ?? node.attr('href')
    node.removeAttr('src').removeAttr('href').removeAttr('srcset').removeAttr('poster')
    if (!source) continue
    const fileUrl = moodleFileUrl(base, source)
    const relative =
      relativePath && !/^[a-z][a-z0-9+.-]*:|^\//i.test(source)
        ? byPath.get(relativePath + source)
        : undefined
    const id = fileUrl ? byUrl.get(fileUrl.href) : relative
    if (id) {
      node.attr('data-learning-file', id)
      continue
    }
    if (node.is('a')) {
      try {
        const url = new URL(source, base + '/')
        if (
          url.origin === new URL(base).origin &&
          url.pathname.startsWith(new URL(base).pathname.replace(/\/$/, '') + '/') &&
          /\/mod\/[a-z0-9_]+\/view\.php$/.test(url.pathname)
        ) {
          const id = url.searchParams.get('id')
          if (id && /^[1-9]\d*$/.test(id)) node.attr('data-learning-module', id)
        }
      } catch {
        // Malformed URLs remain inert.
      }
    }
  }
  for (const node of $('*').toArray()) {
    if (!('attribs' in node)) continue
    for (const name of Object.keys(node.attribs)) {
      if (/^on|sesskey|password|token|csrf|nonce|^action$|^srcdoc$/i.test(name))
        $(node).removeAttr(name)
    }
  }
  return $.html()
}

const chapterSchema = z.object({
  title: z.string(),
  href: z.string(),
  level: z.number().optional(),
  subitems: z
    .array(z.object({ title: z.string(), href: z.string(), level: z.number().optional() }))
    .optional(),
})

function bookChapters(contents: z.infer<typeof rawFile>[], files: StoredFile[]): BookChapter[] {
  const structure = contents.find(
    (file) => file.type === 'content' && file.filename === 'structure',
  )
  if (!structure?.content) return []
  let chapters: unknown
  try {
    chapters = JSON.parse(structure.content)
  } catch {
    throw new MoodleError('response_schema')
  }
  const parsed = z.array(chapterSchema).safeParse(chapters)
  if (!parsed.success) throw new MoodleError('response_schema')
  return parsed.data.flatMap((chapter) =>
    [chapter, ...(chapter.subitems ?? [])].flatMap((item) => {
      const file = files.find(({ path, name }) => path + name === '/' + item.href)
      return file
        ? [{ fileId: file.id, title: moodleText(item.title), depth: item.level ?? 0 }]
        : []
    }),
  )
}

const pageSchema = z.object({
  pages: z.array(
    z.object({
      id: remoteId,
      coursemodule: remoteId,
      content: optionalText,
      contentfiles: z.array(rawFile).nullish(),
    }),
  ),
  warnings: z.array(z.unknown()).optional(),
})

export async function resolveResource(
  context: LearningContext,
  location: ActivityLocation,
): Promise<ResourceManifest> {
  const { account, call, token } = context
  const sections = await call(
    'core_course_get_contents',
    {
      courseid: String(location.courseId),
      'options[0][name]': 'cmid',
      'options[0][value]': String(location.moduleId),
    },
    sectionsSchema,
  )
  const section = sections.find(({ modules }) => modules.some(({ id }) => id === location.moduleId))
  const module = section?.modules.find(({ id }) => id === location.moduleId)
  if (!section || section.uservisible === false || !module || module.uservisible === false)
    throw new MoodleError('denied')
  let source = module.contents ?? []
  let html = module.description
  let instanceId = module.instance
  if (module.modname === 'page' && account.capabilities.includes('mod_page_get_pages_by_courses')) {
    const { pages } = await call(
      'mod_page_get_pages_by_courses',
      { 'courseids[0]': String(location.courseId) },
      pageSchema,
    )
    const page = pages.find(({ coursemodule }) => coursemodule === location.moduleId)
    if (!page) throw new MoodleError('denied')
    source = source
      .filter((item) => !(item.filename === 'index.html' && !item.filesize))
      .concat(page.contentfiles ?? [])
    html = page.content
    instanceId = page.id
  }
  const files = registerFiles(account.server, source)
  const pageExport =
    module.modname === 'page' && !account.capabilities.includes('mod_page_get_pages_by_courses')
      ? files.find((file) => file.name === 'index.html' && file.path === '/')
      : undefined
  const chapters =
    module.modname === 'book'
      ? bookChapters(source, files)
      : pageExport
        ? [{ fileId: pageExport.id, title: moodleText(module.name), depth: 0 }]
        : undefined
  return {
    ...location,
    instanceId,
    tracking: module.completion,
    type: module.modname,
    name: moodleText(module.name),
    section: moodleText(section.name),
    html: html ? educationalHtml(html, account.server, files, token) : undefined,
    files,
    chapters,
    updated: Date.now(),
  }
}

const courseOverviewSchema = z.array(
  z.object({
    id: remoteId,
    fullname: optionalText,
    summary: optionalText,
    overviewfiles: z.array(rawFile).nullish(),
  }),
)

export async function resolveCourseOverview(
  context: LearningContext,
  courseId: number,
): Promise<ResourceManifest> {
  const result = await context.call(
    'core_enrol_get_users_courses',
    {
      userid: String(context.account.userId),
      returnusercount: '0',
    },
    courseOverviewSchema,
  )
  const course = result.find(({ id }) => id === courseId)
  if (!course) throw new MoodleError('denied')
  const files = registerFiles(context.account.server, course.overviewfiles ?? [])
  return {
    courseId,
    moduleId: 0,
    type: 'course',
    name: moodleText(course.fullname),
    section: '',
    files,
    updated: Date.now(),
  }
}
