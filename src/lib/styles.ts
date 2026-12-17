// Shared class names, so every screen uses the same buttons, inputs and surfaces.

/** Join class names, skipping falsy ones */
export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

/** The card / panel background used everywhere */
export const surface = 'rounded-2xl border border-white/[0.06] bg-zinc-900/60'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'
export type ButtonSize = 'sm' | 'md'

const VARIANT: Record<ButtonVariant, string> = {
  primary: 'bg-zinc-100 font-medium text-zinc-900 hover:bg-white',
  secondary: 'bg-zinc-800 text-zinc-100 hover:bg-zinc-700',
  ghost: 'text-zinc-400 hover:bg-white/5 hover:text-zinc-100',
  danger: 'text-zinc-500 hover:bg-red-500/10 hover:text-red-400',
}
const SIZE: Record<ButtonSize, string> = { sm: 'h-8 px-3 text-sm', md: 'h-10 px-4 text-sm' }

export const buttonClass = (variant: ButtonVariant = 'secondary', size: ButtonSize = 'md') =>
  cx(
    'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg transition-colors',
    'disabled:pointer-events-none disabled:opacity-50',
    VARIANT[variant],
    SIZE[size],
  )

// 16px text on phones stops iOS from zooming in when a field is tapped
export const fieldClass =
  'rounded-lg border border-zinc-800 bg-white/[0.03] px-3 text-base text-zinc-100 outline-none transition-colors placeholder:text-zinc-600 focus:border-zinc-500 sm:text-sm'

export type Tone = 'neutral' | 'muted' | 'red' | 'amber' | 'green' | 'blue'

const TONE: Record<Tone, string> = {
  neutral: 'bg-zinc-800 text-zinc-300',
  muted: 'bg-zinc-800/60 text-zinc-500',
  red: 'bg-red-500/15 text-red-300',
  amber: 'bg-amber-500/15 text-amber-300',
  green: 'bg-emerald-500/15 text-emerald-300',
  blue: 'bg-sky-500/15 text-sky-300',
}

export const badgeClass = (tone: Tone = 'neutral') =>
  cx('inline-flex shrink-0 items-center rounded-md px-1.5 py-0.5 text-xs font-medium', TONE[tone])

/** "entry_fees" → "Entry fees" */
export const label = (s: string) => {
  const t = s.replace(/_/g, ' ')
  return t.charAt(0).toUpperCase() + t.slice(1)
}
