'use client'

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { LogOut, Menu, Moon, Search, Sun, X } from 'lucide-react'
import * as React from 'react'
import { useCan, useCompany } from '~/context/CompanyContext'
import { logout } from '~/server/actions/auth'
import { unwrap } from '~/utils/action'
import { CommandPalette } from './CommandPalette'
import { isVisible, navigation, type NavItem } from './navigation'
import { useFeedback } from './ui'

const allItems = navigation.flatMap((group) => group.items)

// L'entrée la plus précise l'emporte : /finance/expenses n'allume pas /finance.
function activeHref(pathname: string) {
  const match = (item: NavItem) => pathname === item.href || pathname.startsWith(`${item.href}/`)
  return allItems.flatMap((item) => [item, ...(item.tabs ?? [])].filter(match).map((found) => ({ href: item.href, length: found.href.length }))).sort((a, b) => b.length - a.length)[0]?.href
}

// Onglets des écrans voisins (Caisse : Vendre, Tickets, Rapport…).
function SectionTabs() {
  const can = useCan()
  const pathname = usePathname()
  const tabs = allItems.find((item) => item.href === activeHref(pathname))?.tabs?.filter((tab) => isVisible(tab, can)) ?? []
  if (tabs.length < 2) return null
  const active = tabs.filter((tab) => pathname === tab.href || pathname.startsWith(`${tab.href}/`)).sort((a, b) => b.href.length - a.href.length)[0]?.href
  return (
    <nav aria-label="Onglets" className="no-print border-b border-slate-200 bg-surface">
      <div className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-2 [scrollbar-width:none] sm:px-4 lg:px-6">
        {tabs.map((tab) => <Link key={tab.href} href={tab.href} aria-current={tab.href === active ? 'page' : undefined} className={`flex h-11 shrink-0 items-center border-b-2 px-3 text-sm font-medium ${tab.href === active ? 'border-primary text-primary-ink' : 'border-transparent text-slate-500 hover:text-slate-950'}`}>{tab.label}</Link>)}
      </div>
    </nav>
  )
}

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  const can = useCan()
  const current = activeHref(usePathname())
  return (
    <nav aria-label="Menu principal" className="flex-1 space-y-3 overflow-y-auto px-3 py-3">
      {navigation.map((group) => {
        const items = group.items.filter((item) => isVisible(item, can))
        if (!items.length) return null
        return (
          <div key={group.label || 'accueil'}>
            {group.label ? <p className="mb-1 px-3 text-xs font-medium text-slate-400">{group.label}</p> : null}
            <ul className="space-y-0.5">
              {items.map((item) => {
                const active = item.href === current
                return (
                  <li key={item.href}>
                    <Link href={item.href} onClick={onNavigate} aria-current={active ? 'page' : undefined} className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium lg:py-1.5 ${active ? 'bg-primary-soft text-primary-ink' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-950'}`}>
                      <item.icon className="size-4 shrink-0" />{item.label}
                    </Link>
                  </li>
                )
              })}
            </ul>
          </div>
        )
      })}
    </nav>
  )
}

function Brand() {
  const { activeCompany } = useCompany()
  return (
    <Link href="/dashboard" className="flex min-w-0 items-center gap-2.5">
      {activeCompany.logoUrl
        ? <img src={activeCompany.logoUrl} alt="" className="size-8 rounded-lg object-contain" />
        : <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary text-sm font-semibold text-white">DS</span>}
      <span className="truncate font-semibold text-slate-950">{activeCompany.name}</span>
    </Link>
  )
}

function UserFooter() {
  const { user } = useCompany()
  const { notify } = useFeedback()
  const router = useRouter()
  const [dark, setDark] = React.useState<boolean | null>(null)
  React.useEffect(() => setDark(document.documentElement.classList.contains('dark')), [])

  function toggleTheme() {
    const next = !document.documentElement.classList.contains('dark')
    document.documentElement.classList.toggle('dark', next)
    try { localStorage.setItem('theme', next ? 'dark' : 'light') } catch { /* stockage indisponible */ }
    setDark(next)
  }

  async function signOut() {
    try {
      await unwrap(logout())
      router.replace('/login')
      router.refresh()
    } catch (error) {
      notify((error as Error).message, 'error')
    }
  }

  const iconButton = 'grid size-9 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-950'
  return (
    <div className="flex items-center gap-1 border-t border-slate-200 p-3">
      <Link href="/settings" className="min-w-0 flex-1 rounded-lg px-2 py-1 hover:bg-slate-100">
        <span className="block truncate text-sm font-medium text-slate-950">{user.name}</span>
        <span className="block truncate text-xs text-slate-500">{user.email}</span>
      </Link>
      <button type="button" onClick={toggleTheme} className={iconButton} aria-label={dark ? 'Passer en thème clair' : 'Passer en thème sombre'}>{dark ? <Sun className="size-4" /> : <Moon className="size-4" />}</button>
      <button type="button" onClick={() => void signOut()} className={iconButton} aria-label="Se déconnecter"><LogOut className="size-4" /></button>
    </div>
  )
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const can = useCan()
  const [drawer, setDrawer] = React.useState(false)
  const [palette, setPalette] = React.useState(false)
  const current = activeHref(pathname)

  React.useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setPalette((open) => !open)
      }
      if (event.key === 'Escape') setDrawer(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const tabs = ['/dashboard', '/pos/register', '/invoices', '/finance', '/products-services', '/crm/customers', '/hr/employees']
    .map((href) => allItems.find((item) => item.href === href))
    .filter((item): item is NavItem => Boolean(item && isVisible(item, can)))
    .slice(0, 4)
  const shortLabels: Record<string, string> = { '/products-services': 'Produits', '/finance': 'Argent' }

  return (
    <div className="min-h-dvh lg:pl-56">
      <a href="#contenu" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[80] focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2 focus:text-white">Aller au contenu</a>

      <aside className="no-print fixed inset-y-0 left-0 z-30 hidden w-56 flex-col border-r border-slate-200 bg-surface lg:flex">
        <div className="px-5 pb-3 pt-5"><Brand /></div>
        <div className="px-3">
          <button type="button" onClick={() => setPalette(true)} className="flex h-9 w-full items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm text-slate-500 hover:border-slate-300">
            <Search className="size-4" />Rechercher<kbd className="ml-auto font-sans text-xs text-slate-400">Ctrl K</kbd>
          </button>
        </div>
        <NavLinks />
        <UserFooter />
      </aside>

      <header className="no-print sticky top-0 z-20 flex h-14 items-center justify-between border-b border-slate-200 bg-surface px-4 lg:hidden">
        <Brand />
        <button type="button" onClick={() => setPalette(true)} className="grid size-11 place-items-center rounded-lg text-slate-600" aria-label="Rechercher"><Search className="size-5" /></button>
      </header>

      <div id="contenu" className="pb-24 lg:pb-6"><SectionTabs />{children}</div>

      <nav aria-label="Raccourcis" className="no-print fixed inset-x-0 bottom-0 z-20 flex border-t border-slate-200 bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden">
        {tabs.map((item) => (
          <Link key={item.href} href={item.href} aria-current={item.href === current ? 'page' : undefined} className={`flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-xs font-medium ${item.href === current ? 'text-primary-ink' : 'text-slate-500'}`}>
            <item.icon className="size-5" />{shortLabels[item.href] ?? item.label}
          </Link>
        ))}
        <button type="button" onClick={() => setDrawer(true)} className="flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-xs font-medium text-slate-500"><Menu className="size-5" />Menu</button>
      </nav>

      {drawer ? (
        <div className="fixed inset-0 z-40 bg-black/50 lg:hidden" onClick={(event) => { if (event.target === event.currentTarget) setDrawer(false) }}>
          <div role="dialog" aria-modal="true" aria-label="Menu" className="drawer-in flex h-full w-72 max-w-[85vw] flex-col bg-surface">
            <div className="flex items-center justify-between py-3 pl-5 pr-3"><Brand /><button type="button" autoFocus onClick={() => setDrawer(false)} className="grid size-11 place-items-center rounded-lg text-slate-500" aria-label="Fermer le menu"><X className="size-5" /></button></div>
            <NavLinks onNavigate={() => setDrawer(false)} />
            <UserFooter />
          </div>
        </div>
      ) : null}
      {palette ? <CommandPalette onClose={() => setPalette(false)} /> : null}
    </div>
  )
}
