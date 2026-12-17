import { NavLink, Outlet } from 'react-router'
import { supabase } from '../lib/supabase'

const links = [
  { to: '/', label: 'Today' },
  { to: '/money', label: 'Money' },
  { to: '/sponsors', label: 'Sponsors' },
  { to: '/trips', label: 'Trips' },
]

const linkClass = ({ isActive }: { isActive: boolean }) =>
  isActive ? 'text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'

export default function Layout() {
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
        <button onClick={() => supabase.auth.signOut()} className="text-sm text-zinc-500">
          Sign out
        </button>
        <NavLink to="/settings" className={(s) => `ml-auto text-sm ${linkClass(s)}`}>Settings</NavLink>
      </header>

      <main className="max-w-2xl mx-auto p-6 pb-24 sm:pb-6">
        <Outlet />
      </main>

      <nav className="sm:hidden fixed bottom-0 inset-x-0 grid grid-cols-4 border-t border-zinc-900 bg-zinc-950">
        {links.map((l) => (
          <NavLink key={l.to} to={l.to} end className={(s) => `py-3 text-center text-sm ${linkClass(s)}`}>
            {l.label}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}