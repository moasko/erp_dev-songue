export default function Loading() {
  return (
    <div className="mx-auto max-w-7xl animate-pulse px-4 py-6 sm:px-6 lg:px-8" role="status" aria-label="Chargement">
      <div className="h-7 w-48 rounded-lg bg-slate-100" />
      <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{[0, 1, 2, 3].map((key) => <div key={key} className="h-28 rounded-xl bg-slate-100" />)}</div>
      <div className="mt-6 h-80 rounded-xl bg-slate-100" />
    </div>
  )
}
