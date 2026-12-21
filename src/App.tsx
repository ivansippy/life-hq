import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './lib/supabase'
import Login from './Login'
import { BrowserRouter, Routes, Route } from 'react-router'
import Layout from './components/Layout'
import Today from './pages/Today'
import Money from './pages/Money'
import Sponsors from './pages/Sponsors'
import Trips from './pages/Trips'
import Settings from './pages/Settings'
import Work from './pages/Work'
import OAuthConsent from './pages/OAuthConsent'
import Outreach from './pages/Outreach'
import Calendar from './pages/Calendar'
import ClientDetail from './pages/ClientDetail'



export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setLoading(false)
    })
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, s) => setSession(s))
    return () => subscription.unsubscribe()
  }, [])

  if (loading) return null
  if (!session) return <Login />

  return (
    <BrowserRouter>
      <Routes>
        <Route path="oauth/consent" element={<OAuthConsent />} />
        <Route element={<Layout />}>
          <Route index element={<Today />} />
          <Route path="calendar" element={<Calendar />} />
          <Route path="money" element={<Money />} />
          <Route path="sponsors" element={<Sponsors />} />
          <Route path="trips" element={<Trips />} />
          <Route path="settings" element={<Settings />} />
          <Route path="work" element={<Work />} />
          <Route path="clients/:id" element={<ClientDetail />} />
          <Route path="outreach" element={<Outreach />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
