export type CsvColumn<T> = { header: string; value: (row: T) => string | number | null | undefined }

// « ; » et BOM : ouverture directe dans Excel en français, accents compris.
export function toCsv<T>(rows: T[], columns: CsvColumn<T>[]) {
  const lines = [columns.map((column) => escapeCell(column.header)), ...rows.map((row) => columns.map((column) => escapeCell(column.value(row))))]
  return `\uFEFF${lines.map((line) => line.join(';')).join('\r\n')}`
}

function escapeCell(value: string | number | null | undefined) {
  if (typeof value === 'number') return String(value).replace('.', ',')
  let cell = value ?? ''
  // Un texte commençant par = + - @ serait exécuté comme formule par le tableur.
  if (/^[=+\-@\t\r]/.test(cell)) cell = `'${cell}`
  return /[";\n\r]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell
}

export function downloadCsv<T>(filename: string, rows: T[], columns: CsvColumn<T>[]) {
  const url = URL.createObjectURL(new Blob([toCsv(rows, columns)], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}
