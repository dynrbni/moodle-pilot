import { useRef } from 'react'
import { Button } from '../../components/ui/button'
import { EducationalContent, safeEducationalHtml } from './content'

export function TextResponse({
  value,
  label,
  html,
  maxLength,
  rows,
  disabled,
  change,
}: {
  value: string
  label: string
  html: boolean
  maxLength: number
  rows: number
  disabled?: boolean
  change: (value: string) => void
}) {
  const input = useRef<HTMLTextAreaElement>(null)
  function format(open: string, close: string) {
    const field = input.current
    if (!field) return
    const { selectionStart, selectionEnd } = field
    const selected = value.slice(selectionStart, selectionEnd)
    const next =
      value.slice(0, selectionStart) + open + selected + close + value.slice(selectionEnd)
    if (next.length > maxLength) return
    change(next)
    requestAnimationFrame(() => {
      field.focus()
      field.setSelectionRange(selectionStart + open.length, selectionEnd + open.length)
    })
  }
  return (
    <div className="quiz-text-answer">
      {html && (
        <div className="learning-toolbar" aria-label="Text formatting" role="group">
          <Button
            type="button"
            variant="outline"
            disabled={disabled}
            onClick={() => format('<strong>', '</strong>')}
          >
            Bold
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={disabled}
            onClick={() => format('<em>', '</em>')}
          >
            Italic
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={disabled}
            onClick={() => format('<p>', '</p>')}
          >
            Paragraph
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={disabled}
            onClick={() => format('<ul><li>', '</li></ul>')}
          >
            List item
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={disabled}
            onClick={() => format('<pre><code>', '</code></pre>')}
          >
            Code block
          </Button>
        </div>
      )}
      <label className="quiz-text-answer">
        {label}
        <textarea
          ref={input}
          className="learning-field"
          value={value}
          rows={rows}
          maxLength={maxLength}
          disabled={disabled}
          onChange={(event) => change(event.target.value)}
        />
      </label>
      {html && (
        <details>
          <summary>Preview formatted text</summary>
          <EducationalContent html={safeEducationalHtml(value)} />
        </details>
      )}
    </div>
  )
}
