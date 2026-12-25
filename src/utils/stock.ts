type Level = { stock: number | null; minStockLevel: number | null }

export const isOut = (item: Level) => item.stock !== null && item.stock <= 0
export const isLow = (item: Level) => item.stock !== null && !isOut(item) && item.stock <= (item.minStockLevel ?? 0)

// Quantité à racheter pour revenir au double du seuil d'alerte.
export function suggestedOrder(item: Level) {
  const minimum = item.minStockLevel ?? 0
  const stock = item.stock ?? 0
  return stock > minimum ? 0 : Math.max(1, minimum * 2 - stock)
}
