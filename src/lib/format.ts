const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

/** 1234.5 → "$1,234.50" */
export const money = (n: number) => usd.format(n)

/** Local date as YYYY-MM-DD (not UTC) */
export const localDate = (d = new Date()) => d.toLocaleDateString('en-CA')