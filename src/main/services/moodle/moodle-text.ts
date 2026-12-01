import { load } from 'cheerio'

export function moodleText(html?: string | null): string {
  if (!html) return ''
  const $ = load(html, {}, false)
  $('script, style, iframe, object, [hidden]').remove()
  $('br').replaceWith('\n')
  $('p,li,div').append('\n')
  return $.root().text().trim()
}
