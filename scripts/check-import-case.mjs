// Fails the build if a relative import's capitalization doesn't match the file on disk.
// macOS ignores filename case, Vercel's Linux builders don't, so this catches the
// mismatch locally before it breaks a deploy.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'

const ROOT = 'src'
const EXTS = ['', '.ts', '.tsx', '.js', '.jsx', '.css', '/index.ts', '/index.tsx']
const IMPORT = /(?:from|import)\s*\(?\s*['"](\.{1,2}\/[^'"]+)['"]/g

// True if every segment of path exists on disk with exactly this case
function existsExact(path) {
  let dir = '.'
  for (const part of path.split('/')) {
    if (part === '.' || part === '') continue
    if (part === '..') {
      dir = join(dir, '..')
      continue
    }
    let names
    try {
      names = readdirSync(dir)
    } catch {
      return false
    }
    if (!names.includes(part)) return false
    dir = join(dir, part)
  }
  return true
}

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    return statSync(p).isDirectory() ? walk(p) : /\.(tsx?|jsx?)$/.test(name) ? [p] : []
  })
}

const problems = []
for (const file of walk(ROOT)) {
  for (const [, spec] of readFileSync(file, 'utf8').matchAll(IMPORT)) {
    const base = relative('.', join(dirname(file), spec))
    if (!EXTS.some((ext) => existsExact(base + ext))) problems.push(`${file}: '${spec}'`)
  }
}

if (problems.length) {
  console.error('Imports that will fail on Vercel (capitalization or missing file):')
  for (const p of problems) console.error('  ' + p)
  process.exit(1)
}
