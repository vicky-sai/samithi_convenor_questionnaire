// Grouped fields named "Row · Column", such as "Gents – Senior · Actual", read best as a
// table when reviewing answers. `name` gives a field's label in the reader's language.
// Labels that do not follow the pattern, in any language, keep the plain list.
const separator = ' · '
export function answerMatrix(fieldList, name) {
  const parts = fieldList.map((f) => {
    const text = String(name(f) || '')
    const at = text.lastIndexOf(separator)
    const row = at > 0 ? text.slice(0, at).trim() : ''
    const column = at > 0 ? text.slice(at + separator.length).trim() : ''
    return row && column ? { row, column, field: f } : null
  })
  if (parts.length < 4 || parts.some((p) => !p)) return null
  const rows = [...new Set(parts.map((p) => p.row))]
  const columns = [...new Set(parts.map((p) => p.column))]
  if (rows.length < 2 || columns.length < 2) return null
  const cells = new Map()
  for (const p of parts) {
    const key = JSON.stringify([p.row, p.column])
    if (cells.has(key)) return null
    cells.set(key, p.field)
  }
  // A table that would be mostly empty is clearer as a list.
  if (cells.size * 2 < rows.length * columns.length) return null
  return { rows, columns, cell: (row, column) => cells.get(JSON.stringify([row, column])) }
}
