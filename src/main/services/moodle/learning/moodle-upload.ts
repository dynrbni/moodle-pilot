import { z } from 'zod'
import { MoodleError } from '../client'
import { remoteId } from '../response-values'
import type { LearningContext } from './session'

const uploadResponse = z.tuple([
  z.object({
    itemid: remoteId,
    userid: remoteId,
    filename: z.string(),
    filesize: remoteId,
  }),
])

export async function uploadMoodleFile(
  context: LearningContext,
  file: { name: string; mime: string; data: Uint8Array },
  item: number,
) {
  const form = new FormData()
  form.set('token', context.token)
  form.set('itemid', String(item))
  form.set('file', new Blob([Uint8Array.from(file.data)], { type: file.mime }), file.name)
  const deadline = AbortSignal.timeout(120_000)
  const signal = AbortSignal.any([context.signal, deadline])
  let response: Response
  let body: unknown
  try {
    response = await fetch(context.account.server + '/webservice/upload.php', {
      method: 'POST',
      redirect: 'manual',
      credentials: 'omit',
      signal,
      body: form,
    })
    if (response.status === 413) throw new MoodleError('file_size')
    if (response.status === 401) throw new MoodleError('expired')
    if (response.status === 403 || (response.status >= 300 && response.status < 400))
      throw new MoodleError('denied')
    if (!response.ok) throw new MoodleError(response.status >= 500 ? 'network' : 'server')
    body = await response.json()
  } catch (error) {
    if (error instanceof MoodleError) throw error
    if (context.signal.aborted) throw new MoodleError('cancelled')
    if (deadline.aborted) throw new MoodleError('timeout')
    throw new MoodleError(error instanceof SyntaxError ? 'invalid_response' : 'network')
  }
  const errorCode = z.object({ errorcode: z.string() }).safeParse(body)
  if (errorCode.success) {
    if (['invalidtoken', 'expiredtoken'].includes(errorCode.data.errorcode))
      throw new MoodleError('expired')
    if (['accessexception', 'nopermissions'].includes(errorCode.data.errorcode))
      throw new MoodleError('denied')
    throw new MoodleError('server')
  }
  const result = uploadResponse.safeParse(body)
  if (!result.success) throw new MoodleError('server')
  const [uploaded] = result.data
  if (
    uploaded.userid !== context.account.userId ||
    uploaded.filesize !== file.data.byteLength ||
    uploaded.filename !== file.name ||
    (item && uploaded.itemid !== item)
  )
    throw new MoodleError('response_schema')
  context.check()
  return uploaded.itemid
}

export function acceptedUploadType(name: string, mime: string, types: string[]) {
  if (!types.length || types.includes('*')) return true
  const extension = name.toLowerCase()
  return types.some((type) => {
    if (type.startsWith('.')) return extension.endsWith(type)
    if (type.endsWith('/*')) return mime.startsWith(type.slice(0, -1))
    if (type.includes('/')) return mime === type
    if (['image', 'audio', 'video'].includes(type)) return mime.startsWith(type + '/')
    // Moodle validates named type groups defined by the server.
    return /^[a-z][a-z0-9_]+$/.test(type)
  })
}
