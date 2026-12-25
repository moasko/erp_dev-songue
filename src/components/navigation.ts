import { Banknote, BarChart3, Boxes, CalendarDays, ClipboardList, Contact, FileText, HandCoins, Handshake, History, Home, Landmark, Package, Receipt, ReceiptText, Settings, ShoppingCart, Target, TrendingDown, TrendingUp, Truck, UserCheck, Users, Wallet, type LucideIcon } from 'lucide-react'

// tabs : écrans voisins, affichés en onglets en haut de la page plutôt que dans
// le menu. module : fonction facultative, activée dans les paramètres.
export type NavItem = { href: string; label: string; icon: LucideIcon; permission?: string; module?: string; keywords?: string; tabs?: NavItem[] }
export type NavGroup = { label: string; items: NavItem[] }

export const navigation: NavGroup[] = [
  { label: '', items: [{ href: '/dashboard', label: 'Accueil', icon: Home, keywords: 'tableau de bord' }] },
  { label: 'Vendre', items: [
    { href: '/pos/register', label: 'Caisse', icon: ShoppingCart, permission: 'pos.read', keywords: 'vente encaisser pos', tabs: [
      { href: '/pos/register', label: 'Vendre', icon: ShoppingCart, permission: 'pos.read' },
      { href: '/pos/history', label: 'Tickets', icon: Receipt, permission: 'pos.read', keywords: 'historique remboursement' },
      { href: '/pos/sales-report', label: 'Rapport de caisse', icon: ClipboardList, permission: 'pos.read' },
    ] },
    { href: '/quotes', label: 'Devis', icon: FileText, permission: 'invoice.read' },
    { href: '/invoices', label: 'Factures', icon: ReceiptText, permission: 'invoice.read' },
    { href: '/crm/customers', label: 'Clients', icon: Contact, permission: 'customer.read', tabs: [
      { href: '/crm/customers', label: 'Clients', icon: Contact, permission: 'customer.read' },
      { href: '/crm/leads', label: 'Prospects', icon: Target, permission: 'customer.read', module: 'prospects' },
      { href: '/crm/deals', label: 'Opportunités', icon: Handshake, permission: 'customer.read', module: 'prospects' },
    ] },
  ] },
  { label: 'Produits', items: [
    { href: '/products-services', label: 'Produits et services', icon: Package, permission: 'inventory.read', keywords: 'articles catégories' },
    { href: '/inventory', label: 'Stock', icon: Boxes, permission: 'inventory.read', keywords: 'inventaire', tabs: [
      { href: '/inventory', label: 'État du stock', icon: Boxes, permission: 'inventory.read' },
      { href: '/inventory/transfers', label: 'Mouvements', icon: History, permission: 'inventory.read' },
    ] },
  ] },
  { label: 'Argent', items: [
    { href: '/purchases/invoices', label: 'Achats', icon: Truck, permission: 'finance.read', tabs: [
      { href: '/purchases/invoices', label: 'Factures d’achat', icon: Truck, permission: 'finance.read' },
      { href: '/purchases/vendors', label: 'Fournisseurs', icon: Handshake, permission: 'finance.read' },
    ] },
    { href: '/finance', label: 'Trésorerie', icon: Wallet, permission: 'finance.read', tabs: [
      { href: '/finance', label: 'Résumé', icon: Wallet, permission: 'finance.read' },
      { href: '/finance/expenses', label: 'Dépenses', icon: TrendingDown, permission: 'finance.read' },
      { href: '/finance/revenues', label: 'Recettes', icon: TrendingUp, permission: 'finance.read' },
      { href: '/finance/bank-accounts', label: 'Comptes', icon: Banknote, permission: 'finance.read' },
    ] },
    { href: '/reports', label: 'Rapports', icon: BarChart3, permission: 'finance.read', tabs: [
      { href: '/reports', label: 'Résultat', icon: BarChart3, permission: 'finance.read', keywords: 'bilan' },
      { href: '/reports/fiscal', label: 'Fiscal Côte d’Ivoire', icon: Landmark, permission: 'finance.read', keywords: 'tva impôts dgi taxe rapport ivoirien' },
    ] },
  ] },
  { label: 'Entreprise', items: [
    { href: '/hr/employees', label: 'Équipe', icon: Users, permission: 'employee.read', keywords: 'personnel rh', tabs: [
      { href: '/hr/employees', label: 'Employés', icon: Users, permission: 'employee.read' },
      { href: '/hr/payrolls', label: 'Paie', icon: HandCoins, permission: 'employee.read', keywords: 'salaires' },
      { href: '/hr/attendances', label: 'Présences', icon: UserCheck, permission: 'employee.read', module: 'attendance' },
      { href: '/hr/leaves', label: 'Congés', icon: CalendarDays, permission: 'employee.read', module: 'attendance' },
      { href: '/hr', label: 'Résumé', icon: ClipboardList, permission: 'employee.read', module: 'attendance' },
    ] },
    { href: '/audit', label: 'Journal d’activité', icon: History, permission: 'audit.read' },
    { href: '/settings', label: 'Paramètres', icon: Settings, keywords: 'compte mot de passe utilisateurs rôles entreprise' },
  ] },
]

export const isVisible = (item: NavItem, can: (permission: string) => boolean) => (!item.permission || can(item.permission)) && (!item.module || can(`module:${item.module}`))

export const quickActions: NavItem[] = [
  { href: '/pos/register', label: 'Nouvelle vente', icon: ShoppingCart, permission: 'pos.sell' },
  { href: '/invoices?new=1', label: 'Nouvelle facture', icon: ReceiptText, permission: 'invoice.create' },
  { href: '/quotes?new=1', label: 'Nouveau devis', icon: FileText, permission: 'invoice.create' },
  { href: '/finance/expenses?new=1', label: 'Nouvelle dépense', icon: TrendingDown, permission: 'finance.manage' },
  { href: '/purchases/invoices?new=1', label: 'Nouvel achat', icon: Truck, permission: 'finance.manage' },
  { href: '/crm/customers?new=1', label: 'Nouveau client', icon: Contact, permission: 'customer.create' },
  { href: '/products-services?new=1', label: 'Nouveau produit', icon: Package, permission: 'inventory.manage' },
]
