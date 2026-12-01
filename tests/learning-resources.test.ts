import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { fileMime, ResourceCache } from '../src/main/services/moodle/learning/resource-cache'
import {
  educationalHtml,
  moodleFileUrl,
  rawFile,
  registerFiles,
  safeFileName,
} from '../src/main/services/moodle/learning/resource-files'

const base = 'https://moodle.example/learning'
const pdf = '/learning/pluginfile.php/24/mod_resource/content/1/notes.pdf'
const accountA = 'a'.repeat(64)
const accountB = 'b'.repeat(64)
const temporary: string[] = []

afterEach(async () => {
  await Promise.all(temporary.splice(0).map((path) => rm(path, { recursive: true, force: true })))
})

describe('authorized Moodle resource files', () => {
  it('normalizes only the Moodle file endpoint within the selected site', () => {
    expect(moodleFileUrl(base, pdf + '?token=ignored')?.href).toBe(
      base + '/webservice/pluginfile.php/24/mod_resource/content/1/notes.pdf',
    )
    expect(
      moodleFileUrl(
        base,
        '/learning/pluginfile.php?file=%2F24%2Fnotes.pdf&token=ignored',
      )?.searchParams.get('file'),
    ).toBe('/24/notes.pdf')
    for (const source of [
      'https://elsewhere.example/learning/pluginfile.php/24/notes.pdf',
      'https://moodle.example/pluginfile.php/24/notes.pdf',
      'https://moodle.example/learning/pluginfile.phpfoo/24/notes.pdf',
      'https://moodle.example/learning/pluginfile.php/../login/token.php',
      'https://user:password@moodle.example/learning/pluginfile.php/24/notes.pdf',
      'javascript:void(0)',
    ])
      expect(moodleFileUrl(base, source)).toBeUndefined()
  })

  it('uses opaque file references and strips active content from Moodle markup', () => {
    const files = registerFiles(base, [rawFile.parse({ fileurl: pdf, filename: 'notes.pdf' })])
    const token = 'synthetic-private-token'
    const html = educationalHtml(
      `
      <script>document.cookie</script><iframe src="https://elsewhere.example"></iframe>
      <img src="https://elsewhere.example/image.jpg" onerror="alert(2)" data-token="${token}">
      <a href="${pdf}?token=${token}">Notes</a>
      <a data-learning-file="${'a'.repeat(64)}" href="javascript:void(0)">Unknown</a>
      <a href="/learning/mod/page/view.php?id=28">Read page</a>
      <a href="/mod/page/view.php?id=29">Outside site</a>
    `,
      base,
      files,
      token,
    )
    expect(html).toContain(`data-learning-file="${files[0]?.id}"`)
    expect(html).toContain('data-learning-module="28"')
    expect(html).not.toMatch(
      /script|src=|href=|onerror|data-token|elsewhere|private-token|module="29"/,
    )
    expect(html).not.toContain('a'.repeat(64))
    expect(safeFileName('../bad\\path.pdf')).toBe('_bad_path.pdf')
  })

  it('checks PDF signatures and distinguishes an expired file response', () => {
    const file = registerFiles(base, [rawFile.parse({ fileurl: pdf, filename: 'notes.pdf' })])[0]
    if (!file) throw new Error('Invalid test fixture')
    expect(fileMime('application/octet-stream', file, Buffer.from('%PDF-1.5'))).toBe(
      'application/pdf',
    )
    expect(() => fileMime('application/pdf', file, Buffer.from('not pdf'))).toThrow(
      'invalid_response',
    )
    expect(() =>
      fileMime('application/json', file, Buffer.from('{"errorcode":"invalidtoken"}')),
    ).toThrow('expired')
  })

  it('isolates resource manifests and disk configuration per account', async () => {
    const path = await mkdtemp(join(tmpdir(), 'moodlepilot-cache-test-'))
    temporary.push(path)
    const cache = new ResourceCache(path)
    const activity = {
      courseId: 4,
      moduleId: 8,
      type: 'resource',
      name: 'Synthetic document',
      section: 'Week one',
      files: [],
      updated: Date.now(),
    }
    cache.saveManifest(accountA, activity)
    await cache.setLimit(accountA, 30)
    expect(cache.manifest(accountA, activity)?.name).toBe(activity.name)
    expect(cache.manifest(accountB, activity)).toBeUndefined()
    expect(cache.limit(accountA)).toBe(30)
    expect(cache.limit(accountB)).toBe(512)
    cache.clear(accountA)
    expect(cache.manifest(accountA, activity)).toBeUndefined()
  })
})
