import { load } from 'cheerio'
import { moodleText } from '../moodle/moodle-text'
import { moodleFileUrl, type StoredFile } from '../moodle/learning/resource-files'
import type { LearningContext } from '../moodle/learning/session'
import { AiError } from './provider'

const maxImageBytes = 2 * 1024 * 1024
const maxImages = 3

export function practiceImageText(files: StoredFile[]) {
  const images: StoredFile[] = []
  return {
    images,
    text(html?: string) {
      if (!html || !/<img\b/i.test(html)) return moodleText(html)
      const $ = load(html, {}, false)
      $('img').each((_index, image) => {
        const id = $(image).attr('data-learning-file')
        const file = files.find((file) => file.id === id)
        if (!file)
          throw new AiError('This question contains an image Moodle did not make available.')
        let index = images.indexOf(file)
        if (index === -1) {
          if (images.length >= maxImages)
            throw new AiError('AI Answer supports up to three images per question.')
          images.push(file)
          index = images.length - 1
        }
        $(image).replaceWith(' [Image ' + (index + 1) + '] ')
      })
      return moodleText($.html())
    },
  }
}

export async function loadPracticeImage(context: LearningContext, file: StoredFile) {
  context.check()
  const url = moodleFileUrl(context.account.server, file.url)
  if (!url || context.account.downloadFiles === false)
    throw new AiError('Moodle did not grant access to this question image.')
  url.searchParams.set('token', context.token)
  let response: Response
  try {
    response = await fetch(url, {
      signal: AbortSignal.any([context.signal, AbortSignal.timeout(12_000)]),
      credentials: 'omit',
      redirect: 'error',
    })
  } catch {
    context.check()
    throw new AiError('Could not download the question image from Moodle.')
  }
  const mime = response.headers.get('content-type')?.split(';')[0]?.toLowerCase()
  if (
    !response.ok ||
    !response.body ||
    !['image/png', 'image/jpeg', 'image/webp'].includes(mime ?? '')
  ) {
    await response.body?.cancel()
    throw new AiError('Moodle did not return a supported PNG, JPEG or WebP question image.')
  }
  if (Number(response.headers.get('content-length')) > maxImageBytes) {
    await response.body.cancel()
    throw new AiError('A question image is larger than 2 MiB.')
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > maxImageBytes) {
        await reader.cancel()
        throw new AiError('A question image is larger than 2 MiB.')
      }
      chunks.push(value)
    }
  } catch (error) {
    context.check()
    if (error instanceof AiError) throw error
    throw new AiError('Could not read the question image from Moodle.')
  } finally {
    reader.releaseLock()
  }
  context.check()
  const bytes = Buffer.concat(chunks, size)
  const validImage =
    mime === 'image/png'
      ? bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))
      : mime === 'image/jpeg'
        ? bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))
        : bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP'
  if (!validImage) throw new AiError('Moodle returned an invalid question image.')
  return {
    type: 'image_url',
    image_url: { url: 'data:' + mime + ';base64,' + bytes.toString('base64') },
  } as const
}
