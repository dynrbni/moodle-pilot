import { Bold, Italic, List, ListOrdered, Underline } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Button } from '../../components/ui/button'
import { safeEducationalHtml } from './content'

const formats = [
  { command: 'bold', label: 'Bold', Icon: Bold },
  { command: 'italic', label: 'Italic', Icon: Italic },
  { command: 'underline', label: 'Underline', Icon: Underline },
  { command: 'insertUnorderedList', label: 'Bulleted list', Icon: List },
  { command: 'insertOrderedList', label: 'Numbered list', Icon: ListOrdered },
] as const

type Format = (typeof formats)[number]['command']
type EssayFieldProps = {
  value: string
  label: string
  disabled: boolean
  change: (value: string) => void
}

const maxLength = 150_000

export function EssayResponse({ html, ...props }: EssayFieldProps & { html: boolean }) {
  if (html) return <RichEssayResponse {...props} />
  return (
    <textarea
      className="learning-field quiz-essay-plain"
      aria-label={props.label}
      value={props.value}
      rows={7}
      maxLength={maxLength}
      disabled={props.disabled}
      onChange={(event) => props.change(event.currentTarget.value)}
    />
  )
}

function RichEssayResponse({ value, label, disabled, change }: EssayFieldProps) {
  const editor = useRef<HTMLDivElement>(null)
  const savedSelection = useRef<Range>(null)
  const appliedValue = useRef<string>(null)
  const [activeFormats, setActiveFormats] = useState<Format[]>([])

  useLayoutEffect(() => {
    const field = editor.current
    if (!field || appliedValue.current === value) return
    appliedValue.current = value
    const html = safeEducationalHtml(value)
    if (field.innerHTML !== html) {
      field.innerHTML = html
      savedSelection.current = null
    }
  }, [value])

  function updateSelection() {
    const field = editor.current
    const selection = window.getSelection()
    if (
      !field ||
      !selection?.rangeCount ||
      !field.contains(selection.getRangeAt(0).commonAncestorContainer)
    )
      return

    savedSelection.current = selection.getRangeAt(0).cloneRange()
    const current = formats
      .filter(({ command }) => document.queryCommandState(command))
      .map(({ command }) => command)
    setActiveFormats((previous) =>
      previous.length === current.length &&
      previous.every((command, index) => command === current[index])
        ? previous
        : current,
    )
  }

  useEffect(() => {
    document.addEventListener('selectionchange', updateSelection)
    return () => document.removeEventListener('selectionchange', updateSelection)
  }, [])

  function publish() {
    const field = editor.current
    if (!field || disabled) return
    const html = safeEducationalHtml(field.innerHTML)
    if (html.length > maxLength) {
      field.innerHTML = safeEducationalHtml(appliedValue.current ?? '')
      savedSelection.current = null
      return
    }
    if (html !== appliedValue.current) {
      appliedValue.current = html
      change(html)
    }
    updateSelection()
  }

  function format(command: Format) {
    const field = editor.current
    if (!field || disabled) return
    const selection = window.getSelection()
    const range = savedSelection.current
    field.focus({ preventScroll: true })
    if (range && selection && field.contains(range.commonAncestorContainer)) {
      selection.removeAllRanges()
      selection.addRange(range)
    }
    // Chromium's editing commands preserve the caret's formatting and undo stack.
    document.execCommand('styleWithCSS', false, 'false')
    document.execCommand(command)
    publish()
  }

  return (
    <div className="quiz-essay-editor">
      <div className="quiz-essay-toolbar" role="group" aria-label="Answer formatting">
        {formats.map(({ command, label, Icon }) => (
          <Button
            key={command}
            type="button"
            variant="ghost"
            size="icon"
            disabled={disabled}
            aria-label={label}
            aria-pressed={activeFormats.includes(command)}
            title={label}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => format(command)}
          >
            <Icon size={16} aria-hidden />
          </Button>
        ))}
      </div>
      <div
        ref={editor}
        className="quiz-essay-input learning-content"
        contentEditable={!disabled}
        role="textbox"
        aria-label={label}
        aria-multiline="true"
        aria-disabled={disabled || undefined}
        onInput={publish}
        onPaste={(event) => {
          if (disabled || event.defaultPrevented) return
          event.preventDefault()
          document.execCommand('insertText', false, event.clipboardData.getData('text/plain'))
        }}
        onDrop={(event) => event.preventDefault()}
      />
    </div>
  )
}
