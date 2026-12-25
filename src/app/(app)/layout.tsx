import { redirect } from 'next/navigation'
import { AppShell } from '~/components/AppShell'
import { FeedbackProvider } from '~/components/ui'
import { CompanyProvider } from '~/context/CompanyContext'
import { getSessionContext, requireAccess } from '~/server/access'
import { isInstalled } from '~/server/company'

const known = [
  'pos.read', 'pos.sell', 'pos.manage', 'invoice.read', 'invoice.create', 'invoice.update', 'invoice.delete',
  'customer.read', 'customer.create', 'customer.update', 'customer.delete', 'inventory.read', 'inventory.manage',
  'finance.read', 'finance.manage', 'audit.read', 'employee.read', 'employee.create', 'employee.update', 'employee.delete', 'company.manage',
]

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  if (!(await getSessionContext())?.company) redirect((await isInstalled()) ? '/login' : '/setup')
  const { user, company, can } = await requireAccess()
  return (
    <CompanyProvider company={{ name: company.name, logoUrl: company.logoUrl, currency: company.currency, locale: company.locale, taxRegime: company.taxRegime, legalName: company.legalName, address: company.address, phone: company.phone, taxId: company.taxId }} user={{ name: user.name, email: user.email, isOwner: user.isOwner }} allowed={[...known.filter(can), ...company.enabledModules.map((key) => `module:${key}`)]}>
      <FeedbackProvider><AppShell>{children}</AppShell></FeedbackProvider>
    </CompanyProvider>
  )
}

// Dépend de la session et de la base : jamais figé au build.
export const dynamic = 'force-dynamic'
