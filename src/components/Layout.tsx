import { NavLink, Outlet, useLocation } from 'react-router'
import { ErrorBoundary } from 'react-error-boundary'
import { supabase } from '../lib/supabase'
import Crash from './Crash'

const links = [
  { to: '/', label: 'Today' },
  { to: '/work', label: 'Work' },
  { to: '/money', label: 'Money' },
  { to: '/sponsors', label: 'Sponsors' },
  { to: '/outreach', label: 'Outreach' },
  { to: '/trips', label: 'Trips' },
]

const linkClass = ({ isActive }: { isActive: boolean }) =>
  isActive ? 'text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'

export default function Layout() {
  const { pathname } = useLocation()

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <header className="flex items-center gap-6 border-b border-zinc-900 px-6 py-3">
        <span className="font-semibold">Life HQ</span>
        <nav className="hidden sm:flex gap-4">
          {links.map((l) => (
            <NavLink key={l.to} to={l.to} end className={linkClass}>
              {l.label}
            </NavLink>
          ))}
        </nav>
        <NavLink to="/settings" className={(s) => `ml-auto text-sm ${linkClass(s)}`}>
          Settings
        </NavLink>
        <button onClick={() => supabase.auth.signOut()} className="text-sm text-zinc-500">
          Sign out
        </button>
      </header>

      <main className="max-w-2xl mx-auto p-6 pb-24 sm:pb-6">
        <ErrorBoundary FallbackComponent={Crash} resetKeys={[pathname]}>
          <Outlet />
        </ErrorBoundary>
      </main>

      <nav
        className="sm:hidden fixed bottom-0 inset-x-0 grid grid-cols-4 border-t border-zinc-900 bg-zinc-950"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        {links.map((l) => (
          <NavLink key={l.to} to={l.to} end className={(s) => `py-3 text-center text-sm ${linkClass(s)}`}>
            {l.label}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}