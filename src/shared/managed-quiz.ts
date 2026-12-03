import type { NativeQuestion } from './quiz-workspace'

export function supportsManagedQuizQuestion(question: NativeQuestion) {
  if (question.unsupported || managedQuizHasMedia(question.html) || question.controls.length !== 1)
    return false
  const control = question.controls[0]
  if (question.type === 'multichoice' && control?.kind === 'radio') {
    return (
      control.options.length >= 2 &&
      control.options.length <= 20 &&
      control.options.every(({ html, value }) => value !== '' && !managedQuizHasMedia(html))
    )
  }
  return (
    ['essay', 'shortanswer', 'numerical'].includes(question.type) &&
    (control?.kind === 'essay' || control?.kind === 'text')
  )
}

function managedQuizHasMedia(html: string) {
  return /<(?:img|video|audio|svg|math|iframe|object|embed)\b/i.test(html)
}

export function normalizeManagedQuizPrompt(text: string) {
  return text.normalize('NFC').trim().replace(/\s+/gu, ' ')
}
