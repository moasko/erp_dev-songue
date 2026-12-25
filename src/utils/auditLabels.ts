const subjects: Record<string, string> = {
  attendance: 'Présences', bank_account: 'Compte', catalog: 'Article', category: 'Catégorie', company: 'Entreprise', customer: 'Client', deal: 'Opportunité', employee: 'Employé', invoice: 'Facture', lead: 'Prospect',
  leave: 'Congé', membership: 'Membre', module: 'Module', payroll: 'Paie', pos: 'Caisse', purchase_invoice: 'Facture d’achat', quote: 'Devis', role: 'Rôle', transaction: 'Opération', user: 'Compte utilisateur', vendor: 'Fournisseur',
}
const verbs: Record<string, string> = {
  created: 'ajout', updated: 'modification', deleted: 'suppression', cancelled: 'annulation', saved: 'enregistrement', transfer: 'virement', restocked: 'réapprovisionnement', status_updated: 'changement de statut', stock_adjusted: 'stock compté',
  profile_updated: 'informations modifiées', created_from_quote: 'création depuis un devis', issued: 'émission', payment_recorded: 'paiement enregistré', payment_cancelled: 'paiement annulé', converted: 'devenu client', decided: 'décision', removed: 'retrait',
  invitation_accepted: 'invitation acceptée', invitation_created: 'invitation envoyée', invitation_revoked: 'invitation annulée', enabled: 'activation', disabled: 'désactivation', paid: 'salaire payé',
  sale_completed: 'vente encaissée', session_opened: 'ouverture', session_closed: 'clôture', ticket_corrected: 'ticket corrigé', ticket_refunded: 'ticket remboursé', password_reset_link_created: 'lien de mot de passe créé',
}

export function auditLabel(action: string) {
  const [subject, verb = ''] = action.split('.')
  return `${subjects[subject] ?? subject} : ${verbs[verb] ?? verb.replaceAll('_', ' ')}`
}

// « facture » ou « suppression » doivent trouver les actions, stockées en anglais.
export function auditActionsMatching(query: string) {
  const normalize = (value: string) => value.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '')
  const needle = normalize(query)
  const match = (labels: Record<string, string>) => Object.keys(labels).filter((key) => normalize(labels[key]).includes(needle))
  return { subjects: match(subjects), verbs: match(verbs) }
}

const fieldLabels: Record<string, string> = {
  reference: '', number: '', name: '', title: '', email: '', total: 'total', amount: 'montant', netAmount: 'net', difference: 'écart', counted: 'compté', previous: 'avant', reason: 'motif', quantity: 'quantité', period: 'période', date: 'date', days: 'jours', role: 'rôle', sku: 'réf.', count: 'nombre', discount: 'remise', expected: 'attendu',
}

export function auditDetails(metadata: string | null) {
  if (!metadata) return ''
  try {
    const values = JSON.parse(metadata) as Record<string, unknown>
    return Object.entries(values).filter(([key, value]) => key in fieldLabels && value !== null && value !== '' && typeof value !== 'object')
      .map(([key, value]) => [fieldLabels[key], typeof value === 'number' ? value.toLocaleString('fr-FR') : String(value)].filter(Boolean).join(' ')).join(' · ')
  } catch {
    return metadata
  }
}
