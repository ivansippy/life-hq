import type { ReactNode } from 'react'
import { Link } from 'react-router'

export default function Card({ title, to, children }: { title: string; to?: string; children: ReactNode }) {
  return (
    <section className="rounded-xl bg-zinc-900 p-4 space-y-2">
      <div className="flex items-baseline justify-between">
        <h2 className="text-sm uppercase tracking-wide text-zinc-500">{title}</h2>
        {to && (
          <Link to={to} className="text-xs text-zinc-500 hover:text-zinc-300">
            Open →
          </Link>
        )}
      </div>
      {children}
    </section>
  )
}