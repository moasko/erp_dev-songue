// Imprime uniquement le document demandé. La copie est posée à la racine de la
// page : un devis de plusieurs pages n'est pas coupé par la fenêtre qui l'affiche.
export function printArea(selector: string) {
  const source = document.querySelector(selector)
  if (!source) return
  const root = document.createElement('div')
  root.className = 'print-root'
  root.append(source.cloneNode(true))
  document.body.append(root)
  document.documentElement.classList.add('printing')
  const clean = () => {
    root.remove()
    document.documentElement.classList.remove('printing')
    window.removeEventListener('afterprint', clean)
  }
  window.addEventListener('afterprint', clean)
  window.print()
}
