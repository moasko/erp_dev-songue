'use client'

import * as React from 'react'
import { currencySymbol, formatMoney, formatSignedMoney } from '~/utils/currency'
import { chargesVat, vatRate } from '~/utils/tax'

export type AppCompany = { name: string; logoUrl: string | null; currency: string; locale: string; taxRegime: string | null; legalName: string | null; address: string | null; phone: string | null; taxId: string | null }
export type AppUser = { name: string; email: string; isOwner: boolean }

type AppContextValue = { activeCompany: AppCompany; user: AppUser; allowed: string[] }

const AppContext = React.createContext<AppContextValue | null>(null)

export function CompanyProvider({ company, user, allowed, children }: { company: AppCompany; user: AppUser; allowed: string[]; children: React.ReactNode }) {
  const value = React.useMemo(() => ({ activeCompany: company, user, allowed }), [company, user, allowed])
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export function useCompany() {
  const context = React.useContext(AppContext)
  if (!context) throw new Error('useCompany doit être utilisé sous <CompanyProvider>.')
  return context
}

// Droits de l'utilisateur, module actif compris. Le serveur les revérifie.
export function useCan() {
  const { allowed } = useCompany()
  return React.useCallback((permission: string) => allowed.includes(permission), [allowed])
}

// Masque une action que l'utilisateur ne peut pas faire.
export function Can({ do: permission, children }: { do: string; children: React.ReactNode }) {
  return useCan()(permission) ? children : null
}

// Selon le régime fiscal, DevSongue facture la TVA ou non.
export function useVat() {
  const { taxRegime } = useCompany().activeCompany
  const enabled = chargesVat(taxRegime)
  return { enabled, defaultRate: enabled ? vatRate : 0, regime: taxRegime }
}

export function useMoney() {
  const { currency, locale } = useCompany().activeCompany
  return React.useMemo(() => ({
    currency,
    locale,
    symbol: currencySymbol(currency),
    formatMoney: (value: number) => formatMoney(value, { currency, locale }),
    formatSignedMoney: (value: number, sign: '+' | '-' = '+') => formatSignedMoney(value, sign, { currency, locale }),
  }), [currency, locale])
}
