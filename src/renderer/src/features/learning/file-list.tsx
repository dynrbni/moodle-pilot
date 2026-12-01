import {
  AudioLines,
  File,
  FileImage,
  FileSpreadsheet,
  FileText,
  Presentation,
  Video,
} from 'lucide-react'
import type { LearningFile } from '../../../../shared/learning'
import { Button } from '../../components/ui/button'
import { fileKind, fileSize } from './files'

const icons = {
  pdf: FileText,
  text: FileText,
  markdown: FileText,
  docx: FileText,
  xlsx: FileSpreadsheet,
  pptx: Presentation,
  image: FileImage,
  audio: AudioLines,
  video: Video,
  unsupported: File,
}

export function FileList({
  title,
  files,
  open,
}: {
  title: string
  files: LearningFile[]
  open: (file: LearningFile) => void
}) {
  if (!files.length) return null
  return (
    <section className="learning-files">
      <div className="group-heading">
        <h3>{title}</h3>
        <span className="group-count">{files.length}</span>
      </div>
      <ul className="group-list record-list">
        {files.map((file) => {
          const kind = fileKind(file)
          const Icon = icons[kind]
          return (
            <li key={file.id}>
              <div className="learning-file-label">
                <span className="activity-icon">
                  <Icon size={16} aria-hidden />
                </span>
                <div>
                  <strong>{file.name}</strong>
                  <p>
                    {[
                      file.path === '/' ? undefined : file.path,
                      file.mime ?? (kind === 'unsupported' ? 'File' : kind.toUpperCase()),
                      file.size === undefined ? undefined : fileSize(file.size),
                      file.modified
                        ? new Date(file.modified * 1000).toLocaleDateString()
                        : undefined,
                      file.cached ? 'Cached' : undefined,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={() => open(file)}
                aria-label={`Open ${file.name}`}
              >
                Open
              </Button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
