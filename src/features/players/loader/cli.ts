// Pure helpers for scripts/load-mlb-players.ts: argument parsing, environment
// checks, the hosted-URL guard and output redaction. No process, fs or network access.

export const MLB_NOTICE_URL = 'https://gdx.mlb.com/components/copyright.txt'

export const MLB_NOTICE = [
  'MLB data notice: data comes from the unofficial MLB Stats API (https://statsapi.mlb.com).',
  `MLB permits only individual, non-commercial, non-bulk use without written authorization (${MLB_NOTICE_URL}).`,
  'This loader is for non-commercial use only. Do not use the loaded data in a commercial product without a license.',
].join('\n')

export const USAGE = [
  'Usage: npm run load:players -- [options]',
  '',
  'Options:',
  '  --dry-run            Fetch and evaluate, write nothing, print the counts. Needs no service role key',
  '  --limit N            Process only the first N candidates',
  '  --player ID          Process only this player id (repeatable)',
  '  --concurrency N      Players processed at once, and max concurrent requests (default 4)',
  '  --delay-ms N         Minimum delay between request starts in ms (default 100)',
  '  --resume             Skip players completed by a previous run with the same options',
  '  --allow-hosted       Allow writing to a non-local Supabase URL',
  '  --emit-sql FILE      Write the data as a SQL script to FILE instead of Supabase. Needs no URL or key',
  '  --emit-sql-max-bytes N  With --emit-sql, split into FILE-part1.sql, FILE-part2.sql... of at most N bytes each',
  '  --help               Show this text',
  '',
  'Environment (or .env): SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY',
].join('\n')

export interface CliOptions {
  dryRun: boolean
  limit?: number
  playerIds: number[]
  concurrency?: number
  delayMs?: number
  resume: boolean
  allowHosted: boolean
  /** Path of the SQL file to write instead of loading into Supabase. */
  emitSql?: string
  /** With --emit-sql, split the script into numbered parts of at most this many bytes. */
  emitSqlMaxBytes?: number
  help: boolean
}

export type ParseResult = { ok: true; options: CliOptions } | { ok: false; error: string }

function parseNonNegativeInt(flag: string, raw: string | undefined, min: number): number | string {
  if (raw === undefined || raw.startsWith('--')) return `${flag} needs a value`
  if (!/^\d+$/.test(raw)) return `${flag} must be a whole number, got "${raw}"`
  const n = Number(raw)
  if (!Number.isSafeInteger(n) || n < min) return `${flag} must be at least ${min}, got "${raw}"`
  return n
}

/** Accepts `--flag value` and `--flag=value`. Unknown flags and stray arguments are errors. */
export function parseCliArgs(argv: readonly string[]): ParseResult {
  const options: CliOptions = { dryRun: false, playerIds: [], resume: false, allowHosted: false, help: false }
  const args: string[] = []
  for (const a of argv) {
    const eq = a.startsWith('--') ? a.indexOf('=') : -1
    if (eq > 0) args.push(a.slice(0, eq), a.slice(eq + 1))
    else args.push(a)
  }

  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    switch (arg) {
      case '--dry-run':
        options.dryRun = true
        break
      case '--resume':
        options.resume = true
        break
      case '--allow-hosted':
        options.allowHosted = true
        break
      case '--help':
        options.help = true
        break
      case '--emit-sql': {
        const value = args[++i]
        if (value === undefined || value === '' || value.startsWith('--')) return { ok: false, error: '--emit-sql needs a file path' }
        options.emitSql = value
        break
      }
      case '--emit-sql-max-bytes': {
        const value = parseNonNegativeInt(arg, args[++i], 10_000)
        if (typeof value === 'string') return { ok: false, error: value }
        options.emitSqlMaxBytes = value
        break
      }
      case '--limit':
      case '--player':
      case '--concurrency':
      case '--delay-ms': {
        const min = arg === '--concurrency' || arg === '--player' ? 1 : 0
        const value = parseNonNegativeInt(arg, args[++i], min)
        if (typeof value === 'string') return { ok: false, error: value }
        if (arg === '--limit') options.limit = value
        else if (arg === '--player') options.playerIds.push(value)
        else if (arg === '--concurrency') options.concurrency = value
        else options.delayMs = value
        break
      }
      default:
        return { ok: false, error: arg.startsWith('--') ? `Unknown option ${arg}` : `Unexpected argument "${arg}"` }
    }
  }
  options.playerIds = [...new Set(options.playerIds)]
  return { ok: true, options }
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]', 'host.docker.internal'])

export function isLocalUrl(value: string): boolean {
  try {
    return LOCAL_HOSTS.has(new URL(value).hostname)
  } catch {
    return false
  }
}

function safeHost(value: string): string {
  try {
    return new URL(value).host
  } catch {
    return '(unparseable url)'
  }
}

export type EnvLike = Readonly<Record<string, string | undefined>>

export interface RunConfig {
  /** Empty in a dry run when no URL is configured. */
  supabaseUrl: string
  /** Undefined in a dry run. Never print it. */
  serviceRoleKey?: string
  /** Set when the target is hosted and was allowed. Callers print it as a warning. */
  warning?: string
}

export type ConfigResult = { ok: true; config: RunConfig } | { ok: false; error: string }

/**
 * Validates environment and target. A dry run writes nothing, so it needs neither the
 * service role key nor the hosted-URL confirmation. A real run needs both.
 * The error text never contains the key.
 */
export function resolveRunConfig(
  options: Pick<CliOptions, 'dryRun' | 'allowHosted'> & { emitSql?: string },
  env: EnvLike,
): ConfigResult {
  const supabaseUrl = env.SUPABASE_URL || env.VITE_SUPABASE_URL || ''
  // Emitting SQL never connects to Supabase, so it needs neither the key nor the hosted guard.
  if (options.dryRun || options.emitSql !== undefined) return { ok: true, config: { supabaseUrl } }

  if (!supabaseUrl) return { ok: false, error: 'Missing SUPABASE_URL (or VITE_SUPABASE_URL in .env).' }
  if (!isLocalUrl(supabaseUrl)) {
    const allowed = options.allowHosted || env.SEED_ALLOW_HOSTED === '1'
    if (!allowed) {
      return {
        ok: false,
        error:
          `Refusing to run: target is not local (${safeHost(supabaseUrl)}).\n` +
          'Re-run with --allow-hosted (or SEED_ALLOW_HOSTED=1) to confirm you want to write player data there.',
      }
    }
  }
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY
  if (!serviceRoleKey) {
    return {
      ok: false,
      error:
        'Missing env var SUPABASE_SERVICE_ROLE_KEY. Local: run `supabase status`. Hosted: Project Settings -> API. Never commit it.',
    }
  }
  const warning = isLocalUrl(supabaseUrl) ? undefined : `WARNING: running against a hosted target (${safeHost(supabaseUrl)}).`
  return { ok: true, config: { supabaseUrl, serviceRoleKey, warning } }
}

/** Replaces every occurrence of each secret in `text`, for output that may echo error messages. */
export function redactSecrets(text: string, secrets: ReadonlyArray<string | undefined>): string {
  let out = text
  for (const secret of secrets) {
    if (secret) out = out.split(secret).join('[redacted]')
  }
  return out
}
