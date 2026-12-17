import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import SponsorCard, { type Sponsor } from '../components/SponsorCard'

const input = 'rounded-lg bg-zinc-900 border border-zinc-800 px-3 py-2'

export default function Sponsors() {
  const [sponsors, setSponsors] = useState<Sponsor[]>([])
  const [showForm, setShowForm] = useState(false)
  const [name, setName] = useState('')
  const [supportType, setSupportType] = useState<Sponsor['support_type']>('product')
  const [cash, setCash] = useState('')
  const [product, setProduct] = useState('')
  const [contractEnd, setContractEnd] = useState('')
  const [error, setError] = useState('')

  async function load() {
    const { data, error } = await supabase
      .from('sponsors')
      .select(`
        id, name, support_type, cash_value, product_value, contract_end,
        deliverables ( id, type, due_date, status, notes )
      `)
      .order('name')
      .order('due_date', { referencedTable: 'deliverables', nullsFirst: false })
    if (error) setError(error.message)
    else setSponsors(data)
  }

  useEffect(() => { load() }, [])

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
    <div className="space-y-6">
      <div className="flex items-baseline justify-between">
        <h1 className="text-2xl font-semibold">Sponsors</h1>
        <span className="text-sm text-zinc-400">{open} open deliverables</span>
      </div>

      {showForm ? (
        <form onSubmit={addSponsor} className="rounded-xl border border-zinc-900 p-4 space-y-3">
          <input placeholder="Sponsor name" value={name} onChange={(e) => setName(e.target.value)} className={`${input} w-full`} />
          <div className="flex gap-2">
            {(['product', 'cash', 'both'] as const).map((t) => (
              <button
                key={t} type="button" onClick={() => setSupportType(t)}
                className={`rounded-lg px-3 py-1 text-sm ${supportType === t ? 'bg-zinc-100 text-zinc-950' : 'bg-zinc-900 text-zinc-400'}`}
              >
                {t}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2">
            {supportType !== 'product' && (
              <input type="number" inputMode="decimal" placeholder="Cash value ($)" value={cash} onChange={(e) => setCash(e.target.value)} className={input} />
            )}
            {supportType !== 'cash' && (
              <input type="number" inputMode="decimal" placeholder="Product value ($)" value={product} onChange={(e) => setProduct(e.target.value)} className={input} />
            )}
            <label className="col-span-2 text-sm text-zinc-500">
              Contract ends
              <input type="date" value={contractEnd} onChange={(e) => setContractEnd(e.target.value)} className={`${input} w-full mt-1`} />
            </label>
          </div>
          {error && <p className="text-red-400 text-sm">{error}</p>}
          <div className="flex gap-2">
            <button className="flex-1 rounded-lg bg-emerald-500 text-zinc-950 font-medium py-2">Save sponsor</button>
            <button type="button" onClick={() => setShowForm(false)} className="rounded-lg px-4 text-zinc-400">Cancel</button>
          </div>
        </form>
      ) : (
        <button onClick={() => setShowForm(true)} className="w-full rounded-xl border border-dashed border-zinc-800 py-3 text-zinc-400">
          + Add sponsor
        </button>
      )}

      {sponsors.map((s) => <SponsorCard key={s.id} sponsor={s} onChange={load} />)}
      {sponsors.length === 0 && <p className="text-zinc-500 text-sm">No sponsors yet.</p>}
    </div>
  )
}