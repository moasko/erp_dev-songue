// Devises et langues proposées à l’installation et dans les paramètres. Le
// formulaire et la validation du serveur lisent la même liste.

export type CurrencyOption = {
  code: string
  label: string
}

export const currencies: Array<CurrencyOption> = [
  { code: 'XOF', label: 'XOF — Franc CFA (BCEAO)' },
  { code: 'XAF', label: 'XAF — Franc CFA (BEAC)' },
  { code: 'GNF', label: 'GNF — Franc guinéen' },
  { code: 'GHS', label: 'GHS — Cedi ghanéen' },
  { code: 'NGN', label: 'NGN — Naira nigérian' },
  { code: 'KES', label: 'KES — Shilling kényan' },
  { code: 'ZAR', label: 'ZAR — Rand sud-africain' },
  { code: 'MAD', label: 'MAD — Dirham marocain' },
  { code: 'TND', label: 'TND — Dinar tunisien' },
  { code: 'DZD', label: 'DZD — Dinar algérien' },
  { code: 'CDF', label: 'CDF — Franc congolais' },
  { code: 'MGA', label: 'MGA — Ariary malgache' },
  { code: 'EUR', label: 'EUR — Euro' },
  { code: 'USD', label: 'USD — Dollar américain' },
  { code: 'CAD', label: 'CAD — Dollar canadien' },
]

export type LocaleOption = {
  code: string
  label: string
}

export const locales: Array<LocaleOption> = [
  { code: 'fr', label: 'Français' },
  { code: 'en', label: 'English' },
]

export const currencyCodes = currencies.map((currency) => currency.code)
export const localeCodes = locales.map((locale) => locale.code)
