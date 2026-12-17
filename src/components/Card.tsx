import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { ChevronRight } from 'lucide-react'
import { surface, cx } from '../lib/styles'

export default function Card({
  title,
  to,
  action,
  className,
  children,
}: {
  title: string
  to?: string
  action?: ReactNode
  className?: string
  children: ReactNode
}) {
  return (
    <section className={cx(surface, 'space-y-3 p-4 sm:p-5', className)}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-medium text-zinc-400">{title}</h2>
        {action}
        {to && (
          <Link to={to} className="-mr-1 flex items-center text-xs text-zinc-500 transition-colors hover:text-zinc-200">
            Open
            <ChevronRight className="size-3.5" />
          </Link>
        )}
      </div>
      {children}
    </section>
  )
}
