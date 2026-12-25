// Imprime uniquement le document demandé. La copie est posée à la racine de la
// page : un devis de plusieurs pages n'est pas coupé par la fenêtre qui l'affiche.
function show(selector: string, prepare?: (root: HTMLElement) => string) {
  const source = document.querySelector(selector)
  if (!source) return
  const root = document.createElement('div')
  root.className = 'print-root'
  root.append(source.cloneNode(true))
  document.body.append(root)
  const page = document.createElement('style')
  if (prepare) page.textContent = prepare(root)
  document.head.append(page)
  document.documentElement.classList.add('printing')
  const clean = () => {
    root.remove()
    page.remove()
    document.documentElement.classList.remove('printing')
    window.removeEventListener('afterprint', clean)
  }
  window.addEventListener('afterprint', clean)
  window.print()
}

export const printArea = (selector: string) => show(selector)

export type RollWidth = 80 | 58

// Reçu sur rouleau : la page prend la largeur du papier et la hauteur exacte du
// reçu, sinon l'imprimante déroule une feuille A4 ou coupe les montants.
export function printReceipt(width: RollWidth) {
  show('.ticket-print-area', (root) => {
    root.classList.add('print-receipt', `print-receipt-${width}`)
    const height = Math.ceil((root.getBoundingClientRect().height * 25.4) / 96) + 2
    return `@media print { @page { size: ${width}mm ${Math.max(height, width + 1)}mm; margin: 0; } }`
  })
}
