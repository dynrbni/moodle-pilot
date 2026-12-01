import { useEffect, useState } from 'react'
import { Button } from '../../components/ui/button'
import { nodes, officeArchive, relationshipId, relationships, xmlPart } from './office-archive'

const rowsPerView = 100
const columnsPerView = 24

function openWorkbook(data: ArrayBuffer) {
  const archive = officeArchive(data, (name) =>
    /^xl\/(?:workbook\.xml|styles\.xml|sharedStrings\.xml|_rels\/workbook\.xml\.rels|worksheets\/[^/]+\.xml)$/.test(
      name,
    ),
  )
  const file = 'xl/workbook.xml'
  const rels = relationships(archive, file)
  const sheets = nodes(xmlPart(archive, file), 'sheet')
    .flatMap((sheet) => {
      const id = relationshipId(sheet)
      const path = id ? rels.get(id) : undefined
      return path
        ? [
            {
              name: sheet.getAttribute('name') || 'Worksheet',
              path,
              hidden:
                sheet.getAttribute('state') !== null && sheet.getAttribute('state') !== 'visible',
            },
          ]
        : []
    })
    .filter((sheet) => !sheet.hidden)
  const strings = nodes(xmlPart(archive, 'xl/sharedStrings.xml'), 'si').map((item) =>
    nodes(item, 't')
      .map((text) => text.textContent)
      .join(''),
  )
  const styles = xmlPart(archive, 'xl/styles.xml')
  const fonts = nodes(nodes(styles, 'fonts')[0], 'font')
  const formats = nodes(nodes(styles, 'cellXfs')[0], 'xf')
  const bold = formats.map(
    (style) => nodes(fonts[Number(style.getAttribute('fontId'))], 'b').length > 0,
  )
  return { archive, sheets, strings, bold }
}

function columnIndex(name: string) {
  let column = 0
  for (const char of name.match(/^[A-Z]+/)?.[0] ?? 'A')
    column = column * 26 + char.charCodeAt(0) - 64
  return column - 1
}

function columnLabel(index: number) {
  let result = ''
  for (let column = index + 1; column > 0; column = Math.floor((column - 1) / 26))
    result = String.fromCharCode(65 + ((column - 1) % 26)) + result
  return result
}

function readSheet(book: ReturnType<typeof openWorkbook>, path: string) {
  const data = xmlPart(book.archive, path)
  if (!data) throw new Error('Worksheet data is missing.')
  const rows = nodes(data, 'row')
  const lastColumn = nodes(data, 'c').reduce(
    (largest, cell) => Math.max(largest, columnIndex(cell.getAttribute('r') ?? 'A')),
    0,
  )
  return { rows, lastColumn }
}

export default function SpreadsheetPreview({ data }: { data: ArrayBuffer }) {
  const [book, setBook] = useState<ReturnType<typeof openWorkbook>>()
  const [index, setIndex] = useState(0)
  const [error, setError] = useState('')
  useEffect(() => {
    let stopped = false
    void Promise.resolve()
      .then(() => openWorkbook(data))
      .then((value) => {
        if (!stopped) setBook(value)
      })
      .catch(() => {
        if (!stopped) setError('The workbook could not be opened.')
      })
    return () => {
      stopped = true
    }
  }, [data])
  if (error)
    return (
      <p role="alert" className="notice error-notice">
        {error}
      </p>
    )
  if (!book) return <p role="status">Opening workbook…</p>
  const sheet = book.sheets[index]
  if (!sheet) return <p className="notice">This workbook has no visible worksheets.</p>
  return (
    <>
      <div className="learning-toolbar">
        <label>
          Worksheet{' '}
          <select
            className="learning-field"
            value={index}
            onChange={(event) => setIndex(Number(event.target.value))}
          >
            {book.sheets.map(({ name, path }, index) => (
              <option value={index} key={path}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <span>Read-only · Formulas use the values saved in the workbook</span>
      </div>
      <Worksheet key={sheet.path} book={book} path={sheet.path} />
    </>
  )
}

function Worksheet({ book, path }: { book: ReturnType<typeof openWorkbook>; path: string }) {
  const [sheet, setSheet] = useState<ReturnType<typeof readSheet>>()
  const [error, setError] = useState('')
  const [rowOffset, setRowOffset] = useState(0)
  const [columnOffset, setColumnOffset] = useState(0)
  useEffect(() => {
    let stopped = false
    void Promise.resolve()
      .then(() => readSheet(book, path))
      .then((value) => {
        if (!stopped) setSheet(value)
      })
      .catch(() => {
        if (!stopped) setError('This worksheet could not be read.')
      })
    return () => {
      stopped = true
    }
  }, [book, path])
  if (error)
    return (
      <p role="alert" className="notice error-notice">
        {error}
      </p>
    )
  if (!sheet) return <p role="status">Reading worksheet…</p>
  if (!sheet.rows.length) return <p className="notice">This worksheet is empty.</p>
  const last = Math.min(sheet.lastColumn + 1, columnOffset + columnsPerView)
  const columns = Array.from({ length: last - columnOffset }, (_, index) => columnOffset + index)
  return (
    <>
      <div className="learning-toolbar" aria-label="Worksheet pagination">
        <Button
          type="button"
          variant="outline"
          disabled={rowOffset === 0}
          onClick={() => setRowOffset(rowOffset - rowsPerView)}
        >
          Previous rows
        </Button>
        <span>
          Rows {rowOffset + 1}–{Math.min(rowOffset + rowsPerView, sheet.rows.length)} of{' '}
          {sheet.rows.length}
        </span>
        <Button
          type="button"
          variant="outline"
          disabled={rowOffset + rowsPerView >= sheet.rows.length}
          onClick={() => setRowOffset(rowOffset + rowsPerView)}
        >
          Next rows
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={columnOffset === 0}
          onClick={() => setColumnOffset(columnOffset - columnsPerView)}
        >
          Previous columns
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={last > sheet.lastColumn}
          onClick={() => setColumnOffset(last)}
        >
          Next columns
        </Button>
      </div>
      <div className="learning-sheet-grid" tabIndex={0} role="region" aria-label="Worksheet cells">
        <table>
          <thead>
            <tr>
              <th scope="col">Row</th>
              {columns.map((index) => (
                <th scope="col" key={index}>
                  {columnLabel(index)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sheet.rows.slice(rowOffset, rowOffset + rowsPerView).map((row, index) => {
              const cells = new Map(
                nodes(row, 'c').map((cell) => [columnIndex(cell.getAttribute('r') ?? 'A'), cell]),
              )
              const number = row.getAttribute('r') ?? String(rowOffset + index + 1)
              return (
                <tr key={number}>
                  <th scope="row">{number}</th>
                  {columns.map((column) => {
                    const cell = cells.get(column)
                    const value = nodes(cell, 'v')[0]?.textContent ?? ''
                    const type = cell?.getAttribute('t')
                    const text =
                      type === 's'
                        ? book.strings[Number(value)]
                        : type === 'inlineStr'
                          ? nodes(cell, 't')
                              .map((part) => part.textContent)
                              .join('')
                          : type === 'b'
                            ? value === '1'
                              ? 'TRUE'
                              : 'FALSE'
                            : value
                    return (
                      <td
                        key={column}
                        data-bold={book.bold[Number(cell?.getAttribute('s'))] || undefined}
                      >
                        {text}
                      </td>
                    )
                  })}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </>
  )
}
