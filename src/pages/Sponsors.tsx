import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useToday } from '../lib/useToday'
import ContentPlanner from '../components/ContentPlanner'
import { supabase } from '../lib/supabase'
import { cx, surface } from '../lib/styles'
import SponsorCard, { type Sponsor } from '../components/SponsorCard'
import { AddButton, Button, ErrorText, Field, Input, Muted, PageHeader, Segmented } from '../components/ui'

const SUPPORT = [
  { value: 'product', label: 'Product' },
  { value: 'cash', label: 'Cash' },
  { value: 'both', label: 'Both' },
] as const

const TABS = [
  { value: 'sponsors', label: 'Sponsors' },
  { value: 'content', label: 'Content' },
] as const

export default function Sponsors() {
  // The tab lives in the address (?tab=content) so the Film today card can link straight to it
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') === 'content' ? 'content' : 'sponsors'
  const today = useToday()
  return (
    <div className="space-y-4">
      <PageHeader title="Sponsors" />
      <Segmented options={TABS} value={tab} onChange={(t) => setParams(t === 'sponsors' ? {} : { tab: t }, { replace: true })} />
      {tab === 'content' ? <ContentPlanner today={today} /> : <SponsorList />}
    </div>
  )
}

function SponsorList() {
  const [sponsors, setSponsors] = useState<Sponsor[]>([])
  const [showForm, setShowForm] = useState(false)
  const [name, setName] = useState('')
  const [supportType, setSupportType] = useState<Sponsor['support_type']>('product')
  const [cash, setCash] = useState('')
  const [product, setProduct] = useState('')
  const [contractEnd, setContractEnd] = useState('')
  const [error, setError] = useState('')

  // Fetch only returns data; apply puts it in state
  const fetchData = useCallback(() => supabase
      .from('sponsors')
      .select(`
        id, name, support_type, cash_value, product_value, contract_end,
        deliverables ( id, type, due_date, status, notes )
      `)
      .order('name')
      .order('due_date', { referencedTable: 'deliverables', nullsFirst: false }), [])
  const apply = useCallback(({ data, error }: Awaited<ReturnType<typeof fetchData>>) => {
    if (error) setError(error.message)
    else setSponsors(data)
  }, [])
  const load = () => fetchData().then(apply)

  useEffect(() => {
    fetchData().then(apply)
  }, [fetchData, apply])

  async function addSponsor(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (!name.trim()) return setError('Name is required')
    const { error } = await supabase.from('sponsors').insert({
      name,
      support_type: supportType,
      cash_value: supportType !== 'product' && cash ? Number(cash) : null,
      product_value: supportType !== 'cash' && product ? Number(product) : null,
      contract_end: contractEnd || null,
    })
    if (error) return setError(error.message)
    setName(''); setCash(''); setProduct(''); setContractEnd('')
    setShowForm(false)
    load()
  }

  const open = sponsors.flatMap((s) => s.deliverables).filter((d) => d.status !== 'done').length

  return (
    <div className="space-y-4">
      <Muted>{`${open} open deliverable${open === 1 ? '' : 's'}`}</Muted>

      {showForm ? (
        <form onSubmit={addSponsor} className={cx(surface, 'space-y-4 p-4 sm:p-5')}>
          <h2 className="font-medium">New sponsor</h2>
          <Field label="Name">
            <Input value={name} onChange={(e) => setName(e.target.value)} className="w-full" />
          </Field>
          <div className="space-y-1.5">
            <p className="text-sm text-zinc-400">Support</p>
            <Segmented options={SUPPORT} value={supportType} onChange={setSupportType} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            {supportType !== 'product' && (
              <Field label="Cash value ($)">
                <Input type="number" inputMode="decimal" value={cash} onChange={(e) => setCash(e.target.value)} className="w-full" />
              </Field>
            )}
            {supportType !== 'cash' && (
              <Field label="Product value ($)">
                <Input type="number" inputMode="decimal" value={product} onChange={(e) => setProduct(e.target.value)} className="w-full" />
              </Field>
            )}
            <Field label="Contract ends" className="col-span-2">
              <Input type="date" value={contractEnd} onChange={(e) => setContractEnd(e.target.value)} className="w-full" />
            </Field>
          </div>
          {error && <ErrorText>{error}</ErrorText>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setShowForm(false)}>Cancel</Button>
            <Button variant="primary">Save sponsor</Button>
          </div>
        </form>
      ) : (
        <AddButton onClick={() => setShowForm(true)}>Add sponsor</AddButton>
      )}

      {sponsors.map((s) => <SponsorCard key={s.id} sponsor={s} onChange={load} />)}
      {sponsors.length === 0 && <Muted>No sponsors yet.</Muted>}
    </div>
  )
}
