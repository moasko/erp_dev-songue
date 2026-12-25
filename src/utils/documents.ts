export type DocumentTotals = { subtotal: number; discount: number; tax: number; total: number }

// Calcul unique, partagé par les formulaires et le serveur : l'aperçu affiché à
// l'écran est toujours égal au montant enregistré.
export function computeDocumentTotals(lines: Array<{ quantity: number; unitPrice: number }>, discountRate: number, taxRate: number): DocumentTotals {
  const subtotal = lines.reduce((sum, line) => sum + line.quantity * Math.round(line.unitPrice), 0)
  const discount = Math.round((subtotal * discountRate) / 100)
  const taxable = Math.max(0, subtotal - discount)
  const tax = Math.round((taxable * taxRate) / 100)
  return { subtotal, discount, tax, total: taxable + tax }
}
