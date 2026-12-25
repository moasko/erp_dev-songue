// Classes partagées par les composants serveur et client.
export const buttonClass = {
  primary: 'inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-lg sm:h-9 bg-primary px-3 text-sm font-semibold text-white hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50',
  secondary: 'inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-lg sm:h-9 border border-slate-200 bg-surface px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50',
  danger: 'inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-lg sm:h-9 bg-rose-600 px-3 text-sm font-semibold text-white hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50',
  icon: 'inline-flex size-10 items-center justify-center rounded-lg border border-slate-200 sm:size-8 text-slate-500 hover:bg-slate-50 hover:text-slate-950 disabled:opacity-40',
  iconDanger: 'inline-flex size-10 items-center justify-center rounded-lg border border-rose-200 sm:size-8 text-rose-600 hover:bg-rose-50 disabled:opacity-40',
}

export const inputClass = 'w-full rounded-lg border border-slate-300 bg-surface px-3 py-1.5 text-sm text-slate-800 outline-none focus:border-primary'
