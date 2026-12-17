import { useEffect, useState } from 'react'
import { localDate } from './format'

/** Today's local date (YYYY-MM-DD), kept current while the app stays open. */
export function useToday() {
  const [today, setToday] = useState(localDate)

  useEffect(() => {
    const check = () => setToday(localDate())
    document.addEventListener('visibilitychange', check) // app reopened
    const timer = setInterval(check, 60_000)             // ticks past midnight while open
    return () => {
      document.removeEventListener('visibilitychange', check)
      clearInterval(timer)
    }
  }, [])

  return today
}