// Small building blocks shared by every screen. Styles live in lib/styles.ts.
import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from 'react'
import { Check, Plus } from 'lucide-react'
import {
  badgeClass,
  buttonClass,
  cx,
  fieldClass,
  type ButtonSize,
  type ButtonVariant,
  type Tone,
} from '../lib/styles'

export function Button({
  variant = 'secondary',
  size = 'md',
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: ButtonSize }) {
  return <button {...props} className={cx(buttonClass(variant, size), className)} />
}

/** Square icon button. Always give it a label for screen readers. */
export function IconButton({
  label,
  danger,
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; danger?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...props}
      className={cx(
        'grid size-8 shrink-0 place-items-center rounded-md text-zinc-600 transition-colors hover:bg-white/5',
        danger ? 'hover:text-red-400' : 'hover:text-zinc-200',
        className,
      )}
    />
  )
}

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cx(fieldClass, 'h-10', className)} />
}

export function Select({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={cx(fieldClass, 'h-10 pr-8', className)} />
}

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={cx(fieldClass, 'py-2 leading-relaxed', className)} />
}

/** A labelled form field */
export function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={cx('block space-y-1.5', className)}>
      <span className="block text-sm text-zinc-400">{label}</span>
      {children}
    </label>
  )
}

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={badgeClass(tone)}>{children}</span>
}

/** Round checkbox with a check mark. `large` is an easy one-handed tap target. */
export function Checkbox({
  checked,
  onChange,
  label,
  large,
}: {
  checked: boolean
  onChange: () => void
  label?: string
  large?: boolean
}) {
  return (
    <span className={cx('relative grid shrink-0 place-items-center', large ? 'size-8' : 'size-5')}>
      <input
        type="checkbox"
        checked={checked}
        onChange={onChange}
        aria-label={label}
        className={cx(
          'peer cursor-pointer appearance-none rounded-full border border-zinc-600 transition-colors checked:border-emerald-500 checked:bg-emerald-500 hover:border-zinc-400',
          large ? 'size-8 border-2' : 'size-5',
        )}
      />
      <Check
        strokeWidth={3}
        className={cx('pointer-events-none absolute text-zinc-950 opacity-0 peer-checked:opacity-100', large ? 'size-4' : 'size-3')}
      />
    </span>
  )
}

/** A row of mutually exclusive options, like tabs */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: readonly { value: T; label: string }[]
  value: T
  onChange: (v: T) => void
}) {
  return (
    <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-900 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={cx(
            'h-8 rounded-md px-3 text-sm transition-colors',
            value === o.value ? 'bg-zinc-700 text-zinc-50' : 'text-zinc-400 hover:text-zinc-200',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children?: ReactNode }) {
  return (
    <header className="flex items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-0.5 text-sm text-zinc-500">{subtitle}</p>}
      </div>
      {children}
    </header>
  )
}

export function SectionTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <h2 className="text-sm font-medium text-zinc-400">{children}</h2>
      {aside}
    </div>
  )
}

export function Progress({ pct, tone = 'green' }: { pct: number; tone?: 'green' | 'red' }) {
  return (
    <div className="h-1.5 overflow-hidden rounded-full bg-zinc-800">
      <div
        className={cx('h-full rounded-full transition-[width]', tone === 'red' ? 'bg-red-500' : 'bg-emerald-500')}
        style={{ width: `${pct}%` }}
      />
    </div>
  )
}

/** Dashed "+ Add something" button that opens a form */
export function AddButton({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-zinc-800 py-3 text-sm text-zinc-400 transition-colors hover:border-zinc-700 hover:text-zinc-200"
    >
      <Plus className="size-4" />
      {children}
    </button>
  )
}

export function Muted({ children }: { children: ReactNode }) {
  return <p className="text-sm text-zinc-500">{children}</p>
}

export function ErrorText({ children }: { children: ReactNode }) {
  return <p className="text-sm text-red-400">{children}</p>
}
