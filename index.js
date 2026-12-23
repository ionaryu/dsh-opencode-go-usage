/**
 * Host half of `dsh-opencode-go-usage`.
 *
 * Serves the OpenCode GO plan usage behind one same-origin route, so the
 * browser never holds the API key:
 *
 *   GET /dsh-opencode-go-usage/usage
 *
 * The key is the one this profile already uses for its `opencode-go` model
 * route: the route's `apiKeyEnv`, then the usual credential references. A
 * reading is a plain `GET {baseUrl}/v1/usage`; responses are cached for
 * `cacheMs`, and a failed refresh keeps the last good reading marked
 * `stale` instead of blanking the chip.
 */

/** Same-origin route the Client half reads. */
const ROUTE_PATH = '/dsh-opencode-go-usage/usage'

/** OpenCode GO gateway, without the version suffix. */
const DEFAULT_BASE_URL = 'https://opencode.ai/zen/go'

/** Credential references tried in order when no route key is configured. */
const FALLBACK_KEY_REFS = ['OPENCODE_GO_API_KEY', 'OPENCODE_API_KEY']

/** Packages whose model route may name the key reference. */
const MODEL_ROUTE_PACKAGES = ['@deepseek-ai/dsh-llm-pi-ai', '@deepseek-ai/dsh-llm-opencode']

/** Usage windows the gateway reports, in display order. */
const WINDOWS = [
  ['rolling', '5h'],
  ['weekly', '7d'],
  ['monthly', '30d'],
]

export const inject = ['webServer']

/**
 * Register the usage route.
 * @param ctx - Host context.
 * @param config - row config; every field is optional.
 */
export function apply(ctx, config) {
  const settings = normalizeSettings(config)
  let lastGood
  let inFlight

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: ROUTE_PATH,
    auth: 'required',
    resource: async request => jsonResponse(await readUsage(forcesRead(request))),
  }))

  /**
   * Last reading, refreshed at most once per `cacheMs`.
   * @param force - bypass the cache, for a user asking for a fresh read.
   */
  async function readUsage(force) {
    const now = Date.now()
    const fresh = lastGood !== undefined && now - lastGood.at < settings.cacheMs
    if (force !== true && fresh) return lastGood.payload
    if (inFlight === undefined) inFlight = refresh().finally(() => { inFlight = undefined })
    return inFlight
  }

  /** One upstream read; never rejects. */
  async function refresh() {
    try {
      const key = await resolveKey()
      if (key === undefined) return fail('no-key', 'No OpenCode GO API key is configured.')
      const response = await fetch(`${settings.baseUrl}/v1/usage`, {
        headers: { authorization: `Bearer ${key.value}`, accept: 'application/json' },
        signal: AbortSignal.timeout(settings.timeoutMs),
      })
      if (response.status === 401 || response.status === 403) {
        return fail('unauthorized', `The gateway rejected ${key.ref} (HTTP ${response.status}).`)
      }
      if (!response.ok) return fail('upstream', `The gateway answered HTTP ${response.status}.`)
      const windows = readWindows(await response.json())
      if (windows.length === 0) return fail('shape', 'The gateway returned no usage windows.')
      const payload = {
        ok: true,
        stale: false,
        fetchedAt: Date.now(),
        refreshMs: settings.refreshMs,
        keyRef: key.ref,
        keySource: key.source,
        windows,
      }
      lastGood = { at: payload.fetchedAt, payload }
      return payload
    } catch (error) {
      const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
      return fail(timedOut ? 'timeout' : 'network', messageOf(error))
    }
  }

  /**
   * Error payload; a recent success is served instead, marked stale.
   * @param code - stable failure code for the Client.
   * @param message - human-readable reason.
   */
  function fail(code, message) {
    const now = Date.now()
    if (lastGood !== undefined && now - lastGood.at < settings.staleMs) {
      return { ...lastGood.payload, stale: true, error: { code, message, at: now } }
    }
    return { ok: false, code, message, fetchedAt: now, refreshMs: settings.refreshMs }
  }

  /** Resolve the API key this profile uses, and name the reference it came from. */
  async function resolveKey() {
    const refs = []
    if (settings.apiKeyEnv !== '') refs.push(settings.apiKeyEnv)
    const routeRef = routeKeyRef()
    if (routeRef !== undefined) refs.push(routeRef)
    refs.push(...FALLBACK_KEY_REFS)

    const credentials = optional('credentials')
    const seen = new Set()
    for (const ref of refs) {
      if (seen.has(ref)) continue
      seen.add(ref)
      if (credentials !== undefined) {
        try {
          const resolved = await credentials.resolve(ref)
          const value = typeof resolved?.value === 'string' ? resolved.value.trim() : ''
          if (value !== '') return { ref, value, source: resolved.source ?? 'store' }
        } catch {
          // A reference the credential service rejects is simply not a source.
        }
      }
      const ambient = typeof process.env[ref] === 'string' ? process.env[ref].trim() : ''
      if (ambient !== '') return { ref, value: ambient, source: 'env' }
    }

    if (credentials !== undefined) {
      try {
        const record = await credentials.readRecord('llm-pi-ai/opencode-go')
        const value = record?.kind === 'api-key' && typeof record.key === 'string' ? record.key.trim() : ''
        if (value !== '') return { ref: 'llm-pi-ai/opencode-go', value, source: 'record' }
      } catch {
        // No login record for that route: nothing to reuse.
      }
    }
    return undefined
  }

  /** The `apiKeyEnv` of the profile's OpenCode GO model route, when it names one. */
  function routeKeyRef() {
    const editor = optional('configEditor')
    if (editor === undefined || typeof editor.configuration !== 'function') return undefined
    try {
      for (const row of editor.configuration()) {
        const name = row?.entry?.options?.name
        if (typeof name !== 'string' || !MODEL_ROUTE_PACKAGES.includes(name)) continue
        const rowConfig = row.entry?.options?.config ?? row.override ?? row.inherited ?? {}
        const providers = rowConfig?.providers
        const env = providers?.['opencode-go']?.apiKeyEnv ?? providers?.opencode?.apiKeyEnv
        if (typeof env === 'string' && env.trim() !== '') return env.trim()
      }
    } catch {
      // A composition without readable rows falls back to the reference list.
    }
    return undefined
  }

  /** An optional Host service, or undefined. */
  function optional(name) {
    try {
      return ctx.get(name)
    } catch {
      return undefined
    }
  }
}

/**
 * Normalize the gateway's usage body into display rows.
 * @param body - parsed `/v1/usage` response.
 * @returns known windows, in display order; unknown keys are ignored.
 */
function readWindows(body) {
  const usage = body?.usage
  if (usage === null || typeof usage !== 'object') return []
  const windows = []
  for (const [id, label] of WINDOWS) {
    const raw = usage[id]
    if (raw === null || typeof raw !== 'object') continue
    windows.push({
      id,
      label,
      percent: toPercent(raw.percent),
      status: typeof raw.status === 'string' ? raw.status : 'unknown',
      resetsAt: typeof raw.resetsAt === 'string' ? raw.resetsAt : null,
    })
  }
  return windows
}

/**
 * Whether the request asks to skip the Host cache.
 * @param request - route request.
 * @returns true for `?refresh=1`.
 */
function forcesRead(request) {
  try {
    return new URL(request.url, 'http://localhost').searchParams.get('refresh') === '1'
  } catch {
    return false
  }
}

/**
 * Percent used, as the chip prints it.
 * @param value - gateway value.
 * @returns whole percent, or null when the gateway sent none.
 */
function toPercent(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  return Math.max(0, Math.min(100, Math.round(value)))
}

/**
 * Row config with defaults applied.
 * @param config - raw row config.
 */
function normalizeSettings(config) {
  const raw = config !== null && typeof config === 'object' ? config : {}
  const baseUrl = typeof raw.baseUrl === 'string' && raw.baseUrl.trim() !== ''
    ? raw.baseUrl.trim().replace(/\/+$/, '')
    : DEFAULT_BASE_URL
  return {
    baseUrl,
    apiKeyEnv: typeof raw.apiKeyEnv === 'string' ? raw.apiKeyEnv.trim() : '',
    cacheMs: clampNumber(raw.cacheMs, 1000, 600000, 30000),
    refreshMs: clampNumber(raw.refreshMs, 15000, 3600000, 60000),
    timeoutMs: clampNumber(raw.timeoutMs, 2000, 120000, 20000),
    staleMs: clampNumber(raw.staleMs, 60000, 86400000, 900000),
  }
}

/**
 * Clamp one numeric setting.
 * @param value - raw value.
 * @param min - lower bound.
 * @param max - upper bound.
 * @param fallback - value used when the setting is absent or unusable.
 */
function clampNumber(value, min, max, fallback) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.max(min, Math.min(max, Math.round(value)))
}

/** Describe a thrown value without leaking anything but the message. */
function messageOf(error) {
  if (error instanceof Error && error.message !== '') return error.message
  return 'The usage request failed.'
}

/** One JSON response. */
function jsonResponse(payload) {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  })
}
