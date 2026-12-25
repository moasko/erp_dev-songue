// Régimes d'imposition ivoiriens, selon le chiffre d'affaires annuel TTC. Les
// deux premiers ne facturent pas la TVA. À confirmer avec un comptable : ces
// seuils changent avec les annexes fiscales.
export const taxRegimes = {
  TEE: { label: 'Entreprenant (TEE)', range: 'jusqu’à 50 millions', max: 50_000_000, vat: false },
  RME: { label: 'Microentreprise (RME)', range: '50 à 200 millions', max: 200_000_000, vat: false },
  RSI: { label: 'Réel simplifié (RSI)', range: '200 à 500 millions', max: 500_000_000, vat: true },
  RNI: { label: 'Réel normal (RNI)', range: 'plus de 500 millions', max: null, vat: true },
} as const

export type TaxRegime = keyof typeof taxRegimes
export const taxRegimeKeys = Object.keys(taxRegimes) as [TaxRegime, ...TaxRegime[]]
export const vatRate = 18

export function readRegime(value: string | null | undefined): TaxRegime | null {
  return value && value in taxRegimes ? (value as TaxRegime) : null
}

export const chargesVat = (value: string | null | undefined) => { const regime = readRegime(value); return regime ? taxRegimes[regime].vat : false }

// Part de TVA contenue dans un montant TTC.
export const vatIncluded = (total: number, rate = vatRate) => total - Math.round((total * 100) / (100 + rate))
