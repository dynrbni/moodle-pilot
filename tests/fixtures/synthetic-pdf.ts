export function syntheticPdf(pages = 2, pagePadding = 0) {
  const pageIds = Array.from({ length: pages }, (_, index) => index * 2 + 4)
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  for (const [index, id] of pageIds.entries()) {
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 500 700] /Resources << /Font << /F1 3 0 R >> >> /Contents ${id + 1} 0 R >>`,
    )
    const stream = `BT /F1 19 Tf 55 630 Td (Fixture reading page ${index + 1}) Tj ET\n%${'x'.repeat(pagePadding)}\n`
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}endstream`)
  }
  let content = '%PDF-1.4\n'
  const offsets = []
  for (const [index, object] of objects.entries()) {
    offsets.push(content.length)
    content += `${index + 1} 0 obj\n${object}\nendobj\n`
  }
  const start = content.length
  content += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const offset of offsets) content += `${String(offset).padStart(10, '0')} 00000 n \n`
  content += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`
  return Buffer.from(content)
}
