// Dates de calendrier au format AAAA-MM-JJ, dans le fuseau du serveur ou du
// navigateur selon l'endroit où la fonction est appelée.
export function dayKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export type Period = { from: string; to: string; start: Date; end: Date }

const pattern = /^\d{4}-\d{2}-\d{2}$/

// Période lue dans l'URL, bornée et toujours valide. Par défaut : le mois courant.
export function readPeriod(params: { from?: string | string[]; to?: string | string[] }): Period {
  const now = new Date()
  const valid = (value: unknown): value is string => typeof value === 'string' && pattern.test(value) && !Number.isNaN(new Date(`${value}T00:00:00`).getTime())
  let from = valid(params.from) ? params.from : dayKey(new Date(now.getFullYear(), now.getMonth(), 1))
  let to = valid(params.to) ? params.to : dayKey(now)
  if (from > to) [from, to] = [to, from]
  return { from, to, start: new Date(`${from}T00:00:00`), end: new Date(`${to}T23:59:59.999`) }
}
