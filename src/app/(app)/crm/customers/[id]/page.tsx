import { notFound } from 'next/navigation'
import { page } from '~/server/page'
import { getCustomerDetail } from '~/server/queries/crm'
import { CustomerDetailView } from '~/views/CustomerDetail'

export const metadata = { title: 'Fiche client' }

export default page(async ({ params }) => {
  const data = await getCustomerDetail(String(params.id))
  if (!data) notFound()
  return <CustomerDetailView data={data} />
})
