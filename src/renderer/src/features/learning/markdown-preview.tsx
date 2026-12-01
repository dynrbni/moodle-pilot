import { marked } from 'marked'
import { useMemo } from 'react'
import { EducationalContent } from './content'

export default function MarkdownPreview({ text }: { text: string }) {
  const html = useMemo(() => marked.parse(text, { async: false }), [text])
  return <EducationalContent html={html} />
}
