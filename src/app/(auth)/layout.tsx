export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center px-4 py-10">
      <div className="w-full max-w-md">
        <p className="mb-6 flex items-center justify-center gap-2.5 font-semibold text-slate-950"><span aria-hidden className="grid size-9 place-items-center rounded-lg bg-primary text-sm font-bold text-white">DS</span>DevSongue</p>
        <div className="panel rounded-xl p-6 sm:p-8">{children}</div>
      </div>
    </main>
  )
}
