import { NavLink, Outlet, useLocation } from 'react-router'
import { ErrorBoundary } from 'react-error-boundary'
import { Briefcase, CalendarDays, Handshake, Plane, Send, Settings, Sun, Wallet } from 'lucide-react'
import { cx } from '../lib/styles'
import Crash from './Crash'

const links = [
  { to: '/', label: 'Today', icon: Sun },
  { to: '/calendar', label: 'Calendar', icon: CalendarDays },
  { to: '/work', label: 'Work', icon: Briefcase },
  { to: '/money', label: 'Money', icon: Wallet },
  { to: '/sponsors', label: 'Sponsors', icon: Handshake },
  { to: '/outreach', label: 'Outreach', icon: Send },
  { to: '/trips', label: 'Trips', icon: Plane },
]

export default function Layout() {
  const { pathname } = useLocation()
  // A client page belongs to Work, so keep that tab lit there
  const lit = (to: string, isActive: boolean) => isActive || (to === '/work' && pathname.startsWith('/clients/'))

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 border-b border-white/[0.06] bg-zinc-950/80 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-3xl items-center gap-6 px-4 sm:px-6">
          <NavLink to="/" className="font-semibold tracking-tight">
            Life HQ
          </NavLink>
          <nav className="hidden items-center gap-1 sm:flex">
            {links.map((l) => (
              <NavLink
                key={l.to}
                to={l.to}
                end
                className={({ isActive }) =>
                  cx(
                    'rounded-md px-2.5 py-1.5 text-sm transition-colors',
                    lit(l.to, isActive) ? 'bg-white/10 text-zinc-50' : 'text-zinc-400 hover:text-zinc-100',
                  )
                }
              >
                {l.label}
              </NavLink>
            ))}
          </nav>
          <NavLink
            to="/settings"
            aria-label="Settings"
            title="Settings"
            className={({ isActive }) =>
              cx(
                'ml-auto grid size-9 place-items-center rounded-md transition-colors',
                isActive ? 'bg-white/10 text-zinc-50' : 'text-zinc-400 hover:text-zinc-100',
              )
            }
          >
            <Settings className="size-[18px]" />
          </NavLink>
        </div>
      </header>

      <main className="mx-auto max-w-2xl px-4 pt-6 pb-28 sm:px-6 sm:pb-12">
        <ErrorBoundary FallbackComponent={Crash} resetKeys={[pathname]}>
          <Outlet />
        </ErrorBoundary>
      </main>

      <nav
        className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-7 border-t border-white/[0.06] bg-zinc-950/90 backdrop-blur sm:hidden"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        {links.map((l) => (
          <NavLink
            key={l.to}
            to={l.to}
            end
            className={({ isActive }) =>
              cx(
                'flex flex-col items-center gap-1 pt-2.5 pb-2 text-[10px] transition-colors',
                lit(l.to, isActive) ? 'text-zinc-50' : 'text-zinc-500',
              )
            }
          >
            <l.icon className="size-5" strokeWidth={1.75} />
            {l.label}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
