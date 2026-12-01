import { strFromU8, unzipSync } from 'fflate'

const MiB = 1024 * 1024
export const maximumOfficePreview = 20 * MiB

export function officeArchive(buffer: ArrayBuffer, select: (path: string) => boolean) {
  let bytes = 0
  let entries = 0
  const archive = unzipSync(new Uint8Array(buffer), {
    filter(file) {
      bytes += file.originalSize
      if (++entries > 5000 || bytes > 96 * MiB || file.originalSize > 24 * MiB) {
        throw new Error('This Office document exceeds the preview limits.')
      }
      return select(file.name)
    },
  })
  return archive
}

export function xmlPart(archive: ReturnType<typeof officeArchive>, name: string) {
  const bytes = archive[name]
  if (!bytes) return undefined
  const source = strFromU8(bytes)
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw new Error('Unsupported Office XML')
  const xml = new DOMParser().parseFromString(source, 'application/xml')
  if (xml.getElementsByTagName('parsererror').length) throw new Error('Invalid Office XML')
  return xml
}

export function nodes(root: Document | Element | undefined, tag: string) {
  return root ? [...root.getElementsByTagNameNS('*', tag)] : []
}

export function relationships(archive: ReturnType<typeof officeArchive>, file: string) {
  const slash = file.lastIndexOf('/')
  const relative = file.slice(0, slash + 1)
  const rels = relative + '_rels/' + file.slice(slash + 1) + '.rels'
  const base = new URL(relative, 'https://office.invalid/')
  return new Map(
    nodes(xmlPart(archive, rels), 'Relationship').flatMap((item) => {
      const id = item.getAttribute('Id')
      const target = item.getAttribute('Target')
      if (!id || !target || item.getAttribute('TargetMode') === 'External') return []
      const resolved = new URL(target, base)
      return resolved.origin === base.origin ? [[id, resolved.pathname.slice(1)]] : []
    }),
  )
}

export function relationshipId(node: Element) {
  return (
    node.getAttributeNS(
      'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
      'id',
    ) ?? node.getAttribute('r:id')
  )
}
