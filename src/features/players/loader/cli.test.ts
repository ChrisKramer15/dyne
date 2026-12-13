import { describe, expect, it } from 'vitest'
import { MLB_NOTICE, USAGE, isLocalUrl, parseCliArgs, redactSecrets, resolveRunConfig } from './cli'

const KEY = 'sb-secret-service-role-key-123'
const LOCAL = 'http://127.0.0.1:54321'
const HOSTED = 'https://abc.supabase.co'

describe('parseCliArgs', () => {
  it('returns defaults for no arguments', () => {
    expect(parseCliArgs([])).toEqual({
      ok: true,
      options: { dryRun: false, playerIds: [], resume: false, allowHosted: false, help: false },
    })
  })

  it('parses flags, spaced and = values, and de-duplicates players', () => {
    const r = parseCliArgs([
      '--dry-run', '--resume', '--allow-hosted', '--limit', '5', '--concurrency=2',
      '--delay-ms', '0', '--player', '10', '--player=11', '--player', '10',
    ])
    expect(r).toEqual({
      ok: true,
      options: {
        dryRun: true, resume: true, allowHosted: true, help: false,
        limit: 5, concurrency: 2, delayMs: 0, playerIds: [10, 11],
      },
    })
  })

  it('parses --emit-sql with a spaced or = value', () => {
    for (const argv of [['--emit-sql', 'out.sql'], ['--emit-sql=out.sql']]) {
      const r = parseCliArgs(argv)
      expect(r.ok && r.options.emitSql).toBe('out.sql')
    }
  })

  it.each([[['--emit-sql']], [['--emit-sql', '--resume']], [['--emit-sql=']]])('rejects %j without a file', (argv) => {
    expect(parseCliArgs(argv)).toEqual({ ok: false, error: '--emit-sql needs a file path' })
  })

  it('parses --help', () => {
    const r = parseCliArgs(['--help'])
    expect(r.ok && r.options.help).toBe(true)
  })

  it.each([
    [['--bogus'], 'Unknown option --bogus'],
    [['stray'], 'Unexpected argument "stray"'],
    [['--limit'], '--limit needs a value'],
    [['--limit', '--resume'], '--limit needs a value'],
    [['--limit', 'abc'], '--limit must be a whole number, got "abc"'],
    [['--limit', '-1'], '--limit must be a whole number, got "-1"'],
    [['--concurrency', '0'], '--concurrency must be at least 1, got "0"'],
    [['--player', '0'], '--player must be at least 1, got "0"'],
  ])('rejects %j', (argv, error) => {
    expect(parseCliArgs(argv)).toEqual({ ok: false, error })
  })
})

describe('isLocalUrl', () => {
  it('recognises local hosts only', () => {
    expect(isLocalUrl(LOCAL)).toBe(true)
    expect(isLocalUrl('http://localhost:54321')).toBe(true)
    expect(isLocalUrl(HOSTED)).toBe(false)
    expect(isLocalUrl('not a url')).toBe(false)
  })
})

describe('resolveRunConfig', () => {
  it('refuses a hosted URL without --allow-hosted and does not leak the key', () => {
    const r = resolveRunConfig(
      { dryRun: false, allowHosted: false },
      { SUPABASE_URL: HOSTED, SUPABASE_SERVICE_ROLE_KEY: KEY },
    )
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.error).toContain('Refusing to run')
      expect(r.error).toContain('abc.supabase.co')
      expect(r.error).not.toContain(KEY)
    }
  })

  it('allows hosted with --allow-hosted or SEED_ALLOW_HOSTED=1, with a warning', () => {
    const env = { SUPABASE_URL: HOSTED, SUPABASE_SERVICE_ROLE_KEY: KEY }
    for (const [opts, e] of [
      [{ dryRun: false, allowHosted: true }, env],
      [{ dryRun: false, allowHosted: false }, { ...env, SEED_ALLOW_HOSTED: '1' }],
    ] as const) {
      const r = resolveRunConfig(opts, e)
      expect(r.ok).toBe(true)
      if (r.ok) {
        expect(r.config.serviceRoleKey).toBe(KEY)
        expect(r.config.warning).toContain('abc.supabase.co')
        expect(r.config.warning).not.toContain(KEY)
      }
    }
  })

  it('accepts a local URL without a warning', () => {
    const r = resolveRunConfig({ dryRun: false, allowHosted: false }, { VITE_SUPABASE_URL: LOCAL, SUPABASE_SERVICE_ROLE_KEY: KEY })
    expect(r).toEqual({ ok: true, config: { supabaseUrl: LOCAL, serviceRoleKey: KEY, warning: undefined } })
  })

  it('errors on missing URL or key without leaking secrets', () => {
    const noUrl = resolveRunConfig({ dryRun: false, allowHosted: false }, { SUPABASE_SERVICE_ROLE_KEY: KEY })
    expect(noUrl.ok).toBe(false)
    if (!noUrl.ok) expect(noUrl.error).not.toContain(KEY)
    const noKey = resolveRunConfig({ dryRun: false, allowHosted: false }, { SUPABASE_URL: LOCAL })
    expect(noKey.ok).toBe(false)
    if (!noKey.ok) expect(noKey.error).toContain('SUPABASE_SERVICE_ROLE_KEY')
  })

  it('--emit-sql needs no URL or key and skips the hosted guard', () => {
    const opts = { dryRun: false, allowHosted: false, emitSql: 'out.sql' }
    expect(resolveRunConfig(opts, {})).toEqual({ ok: true, config: { supabaseUrl: '' } })
    const hosted = resolveRunConfig(opts, { SUPABASE_URL: HOSTED, SUPABASE_SERVICE_ROLE_KEY: KEY })
    expect(hosted).toEqual({ ok: true, config: { supabaseUrl: HOSTED } })
  })

  it('dry run needs no key and ignores the hosted guard, and never exposes the key', () => {
    const r = resolveRunConfig({ dryRun: true, allowHosted: false }, { SUPABASE_URL: HOSTED, SUPABASE_SERVICE_ROLE_KEY: KEY })
    expect(r).toEqual({ ok: true, config: { supabaseUrl: HOSTED } })
    expect(resolveRunConfig({ dryRun: true, allowHosted: false }, {})).toEqual({ ok: true, config: { supabaseUrl: '' } })
  })
})

describe('static output text', () => {
  it('notice and usage never contain a key', () => {
    expect(MLB_NOTICE).not.toContain(KEY)
    expect(USAGE).not.toContain(KEY)
  })
})

describe('redactSecrets', () => {
  it('replaces every occurrence of each secret', () => {
    const out = redactSecrets(`fail ${KEY} then ${KEY} and other-secret`, [KEY, 'other-secret'])
    expect(out).toBe('fail [redacted] then [redacted] and [redacted]')
    expect(out).not.toContain(KEY)
  })

  it('ignores undefined and empty secrets', () => {
    expect(redactSecrets('plain', [undefined, ''])).toBe('plain')
  })
})
