/**
 * Client half of `dsh-opencode-go-usage`.
 *
 * Renders the plan usage as one compact chip in the composer tool row, beside
 * the access-mode control. The chip polls the Host's same-origin route, so the
 * API key stays on the Host.
 */

window.__ModuleLoader__.load({
  id: '@ionaryu/dsh-opencode-go-usage',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const ENDPOINT = '/dsh-opencode-go-usage/usage'
    const FORCE_ENDPOINT = `${ENDPOINT}?refresh=1`
    const NS = 'plugin.dsh-opencode-go-usage'
    const DEFAULT_REFRESH_MS = 60000
    const MIN_REFRESH_MS = 15000
    const CHIP_ORDER = 60

    const DICT_EN = {
      title: 'OpenCode GO plan usage',
      used: 'used',
      w_rolling: '5-hour window',
      w_weekly: 'Weekly window',
      w_monthly: 'Monthly window',
      lineReset: '{window} · {percent} used · resets in {reset}',
      lineResetDue: '{window} · {percent} used · the window is resetting',
      lineNoReset: '{window} · {percent} used',
      stale: 'Showing the last reading: {message}',
      staleAge: 'Showing the reading from {age} ago: {message}',
      failed: '{message}',
      noKey: 'No OpenCode GO API key is configured, so there is nothing to show.',
      refreshHint: 'Click to refresh',
      refreshing: 'Refreshing…',
      unavailable: 'OpenCode GO usage is unavailable',
      aria: 'OpenCode GO plan usage: {summary}',
      ariaUnavailable: 'OpenCode GO plan usage is unavailable',
    }

    const DICT_ZH = {
      title: 'OpenCode GO 套餐用量',
      used: '已用',
      w_rolling: '5 小时窗口',
      w_weekly: '每周窗口',
      w_monthly: '每月窗口',
      lineReset: '{window} · 已用 {percent} · {reset} 后重置',
      lineResetDue: '{window} · 已用 {percent} · 窗口正在重置',
      lineNoReset: '{window} · 已用 {percent}',
      stale: '显示上次读数：{message}',
      staleAge: '显示 {age} 前的读数：{message}',
      failed: '{message}',
      noKey: '未配置 OpenCode GO API 密钥，暂无可显示的数据。',
      refreshHint: '点击刷新',
      refreshing: '正在刷新…',
      unavailable: 'OpenCode GO 用量不可用',
      aria: 'OpenCode GO 套餐用量：{summary}',
      ariaUnavailable: 'OpenCode GO 套餐用量不可用',
    }

    /**
     * Translate with the bundled English dictionary, for shells without locale.
     * @param key - dictionary key.
     * @param params - placeholder values.
     * @returns the rendered text, or the key itself.
     */
    function translateFallback(key, params) {
      const template = DICT_EN[key] ?? key
      if (params === undefined) return template
      return template.replace(/\{(\w+)\}/g, (match, name) => (name in params ? String(params[name]) : match))
    }

    /**
     * Whole-percent ink: quiet below 80%, amber from 80%, red from 95%.
     * @param percent - percent used, or null.
     * @returns a theme token reference.
     */
    function percentColor(percent) {
      if (percent === null) return 'var(--dsw-alias-label-caption)'
      if (percent >= 95) return 'var(--dsw-alias-state-error-primary)'
      if (percent >= 80) return 'var(--dsw-alias-state-warn-primary)'
      return 'var(--dsw-alias-label-secondary)'
    }

    /**
     * Dot ink: critical first, then stale or near-limit, otherwise silent.
     * @param worst - highest percent used across the windows.
     * @param stale - whether the reading is old.
     * @returns a theme token reference.
     */
    function dotColor(worst, stale) {
      if (worst >= 95) return 'var(--dsw-alias-state-error-primary)'
      if (stale || worst >= 80) return 'var(--dsw-alias-state-warn-primary)'
      return 'var(--dsw-alias-state-idle-primary)'
    }

    /**
     * "4h 3m" style remaining time.
     * @param iso - window reset stamp.
     * @param now - current time in milliseconds.
     * @returns the countdown, or null when the stamp is absent or already past.
     */
    function formatCountdown(iso, now) {
      if (typeof iso !== 'string') return null
      const target = Date.parse(iso)
      if (!Number.isFinite(target)) return null
      const remaining = target - now
      if (remaining <= 0) return null
      const totalMinutes = Math.max(1, Math.round(remaining / 60000))
      const days = Math.floor(totalMinutes / 1440)
      const hours = Math.floor((totalMinutes % 1440) / 60)
      const minutes = totalMinutes % 60
      if (days > 0) return hours > 0 ? `${days}d ${hours}h` : `${days}d`
      if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`
      return `${minutes}m`
    }

    /**
     * Coarse age of a reading.
     * @param at - reading timestamp.
     * @param now - current time in milliseconds.
     * @returns "12m" / "3h", or null for a reading under a minute old.
     */
    function formatAge(at, now) {
      if (typeof at !== 'number' || !Number.isFinite(at)) return null
      const minutes = Math.round(Math.max(0, now - at) / 60000)
      if (minutes < 1) return null
      if (minutes < 60) return `${minutes}m`
      return `${Math.round(minutes / 60)}h`
    }

    /**
     * Re-render on a slow clock so the countdowns stay true.
     * @param intervalMs - tick length.
     * @returns the current time in milliseconds.
     */
    function useNow(intervalMs) {
      const [now, setNow] = React.useState(() => Date.now())
      React.useEffect(() => {
        const id = setInterval(() => setNow(Date.now()), intervalMs)
        return () => clearInterval(id)
      }, [intervalMs])
      return now
    }

    /**
     * Poll the Host route.
     * @returns the current state and a manual refresh callback.
     */
    function useUsage() {
      const [state, setState] = React.useState({
        phase: 'loading',
        payload: null,
        message: null,
        refreshing: false,
      })
      const refreshRef = React.useRef(() => {})

      React.useEffect(() => {
        let alive = true
        let timer
        let controller

        const schedule = (delay) => {
          if (timer !== undefined) clearTimeout(timer)
          timer = setTimeout(() => { void tick(false) }, delay)
        }

        async function tick(force) {
          if (!alive) return
          if (force) setState(previous => ({ ...previous, refreshing: true }))
          if (controller !== undefined) controller.abort()
          const current = new AbortController()
          controller = current
          let nextDelay = DEFAULT_REFRESH_MS
          try {
            const response = await fetch(force ? FORCE_ENDPOINT : ENDPOINT, {
              signal: current.signal,
              cache: 'no-store',
              headers: { accept: 'application/json' },
            })
            if (!response.ok) throw new Error(`HTTP ${response.status}`)
            const payload = await response.json()
            if (!alive) return
            if (typeof payload?.refreshMs === 'number') nextDelay = Math.max(MIN_REFRESH_MS, payload.refreshMs)
            setState(payload?.ok === false
              ? { phase: 'error', payload, message: String(payload?.message ?? ''), refreshing: false }
              : { phase: 'ready', payload, message: null, refreshing: false })
          } catch (error) {
            if (!alive || current.signal.aborted) return
            const message = error instanceof Error ? error.message : String(error)
            setState(previous => ({
              phase: 'error',
              payload: previous.payload,
              message,
              refreshing: false,
            }))
          } finally {
            if (alive) schedule(nextDelay)
          }
        }

        const onVisible = () => {
          if (document.visibilityState === 'visible') void tick(false)
        }

        refreshRef.current = () => { void tick(true) }
        void tick(false)
        document.addEventListener('visibilitychange', onVisible)
        return () => {
          alive = false
          if (timer !== undefined) clearTimeout(timer)
          if (controller !== undefined) controller.abort()
          document.removeEventListener('visibilitychange', onVisible)
        }
      }, [])

      return [state, React.useCallback(() => { refreshRef.current() }, [])]
    }

    /**
     * Localized name of one usage window.
     * @param item - window row.
     * @param t - translate function.
     * @returns the window name.
     */
    function windowName(item, t) {
      const key = `w_${item.id}`
      const text = t(key)
      return text === key ? item.label : text
    }

    /**
     * The chip shell: one 28px button sized like the controls beside it.
     * @param props - children, title, aria label, pending state and click handler.
     * @returns the button element.
     */
    function ChipFrame(props) {
      const [hover, setHover] = React.useState(false)
      const [focused, setFocused] = React.useState(false)
      return h('button', {
        type: 'button',
        title: props.title,
        'aria-label': props.ariaLabel,
        'aria-busy': props.refreshing === true,
        onMouseEnter: () => setHover(true),
        onMouseLeave: () => setHover(false),
        onFocus: () => setFocused(true),
        onBlur: () => setFocused(false),
        onMouseDown: event => event.preventDefault(),
        onClick: props.onClick,
        style: {
          display: 'inline-flex',
          alignItems: 'center',
          gap: 5,
          flex: 'none',
          height: 28,
          maxWidth: '100%',
          padding: '0 8px',
          margin: 0,
          border: 'none',
          borderRadius: 'var(--dsw-radius-sm)',
          background: hover ? 'var(--dsw-alias-interactive-bg-hover)' : 'transparent',
          boxShadow: focused ? '0 0 0 2px var(--dsw-alias-brand-primary)' : 'none',
          color: 'var(--dsw-alias-label-secondary)',
          fontFamily: 'inherit',
          fontSize: 13,
          fontWeight: 500,
          lineHeight: '20px',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          cursor: 'pointer',
          opacity: props.refreshing === true ? 0.65 : 1,
        },
      }, props.children)
    }

    /**
     * One dot plus glyph chip, used for every state without numbers.
     * @param props - dot ink, glyph, title, aria label and click handler.
     * @returns the chip element.
     */
    function SilentChip(props) {
      return h(ChipFrame, {
        title: props.title,
        ariaLabel: props.ariaLabel,
        refreshing: props.refreshing,
        onClick: props.onClick,
      }, [
        h('span', {
          key: 'dot',
          style: { flex: 'none', width: 6, height: 6, borderRadius: 3, background: props.dot },
        }),
        h('span', { key: 'glyph', style: { color: 'var(--dsw-alias-label-caption)' } }, '—'),
      ])
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        const locale = ctx.get('locale')
        if (locale !== undefined && typeof locale.register === 'function') {
          ctx.effect(() => {
            const disposers = [
              locale.register(NS, 'en', DICT_EN),
              locale.register(NS, 'zh', DICT_ZH),
            ]
            return () => {
              for (const dispose of disposers) {
                try {
                  dispose()
                } catch {
                  // A registry already torn down needs no cleanup.
                }
              }
            }
          }, 'opencode-go-usage: locale')
        }
        const t = locale !== undefined && typeof locale.bind === 'function'
          ? locale.bind(NS)
          : translateFallback

        /**
         * The usage chip.
         * @returns the chip, or null only on the very first, still-pending read.
         */
        function UsageChip() {
          const [state, refresh] = useUsage()
          const now = useNow(30000)
          const payload = state.payload
          const windows = Array.isArray(payload?.windows) ? payload.windows : []
          const code = payload?.code ?? null
          const failed = state.phase === 'error'
          const stale = Boolean(payload?.stale) || (failed && windows.length > 0)
          const message = state.message ?? payload?.error?.message ?? ''

          if (windows.length === 0) {
            if (state.phase === 'loading') return null
            const noKey = code === 'no-key'
            const reason = noKey ? t('noKey') : (message === '' ? t('unavailable') : t('failed', { message }))
            return h(SilentChip, {
              title: [t('title'), reason, state.refreshing ? t('refreshing') : t('refreshHint')].join('\n'),
              ariaLabel: `${t('ariaUnavailable')}. ${reason}`,
              dot: noKey ? 'var(--dsw-alias-state-idle-primary)' : 'var(--dsw-alias-state-error-primary)',
              refreshing: state.refreshing,
              onClick: refresh,
            })
          }

          const worst = windows.reduce((max, item) => Math.max(max, item.percent ?? 0), 0)
          const lines = [t('title')]
          for (const item of windows) {
            const name = windowName(item, t)
            const percent = item.percent === null ? '—' : `${item.percent}%`
            const reset = formatCountdown(item.resetsAt, now)
            if (reset !== null) {
              lines.push(t('lineReset', { window: name, percent, reset }))
            } else if (typeof item.resetsAt === 'string') {
              lines.push(t('lineResetDue', { window: name, percent }))
            } else {
              lines.push(t('lineNoReset', { window: name, percent }))
            }
          }
          if (stale && message !== '') {
            const age = formatAge(payload?.fetchedAt, now)
            lines.push(age === null
              ? t('stale', { message })
              : t('staleAge', { age, message }))
          }
          lines.push(state.refreshing ? t('refreshing') : t('refreshHint'))

          const summary = windows
            .map(item => `${item.label} ${item.percent === null ? '—' : `${item.percent}%`}`)
            .join(', ')

          const children = [
            h('span', {
              key: 'dot',
              style: {
                flex: 'none',
                width: 6,
                height: 6,
                borderRadius: 3,
                background: dotColor(worst, stale),
              },
            }),
            h('span', {
              key: 'used',
              style: { color: 'var(--dsw-alias-label-caption)' },
            }, t('used')),
          ]
          for (const item of windows) {
            if (children.length > 2) {
              children.push(h('span', {
                key: `sep-${item.id}`,
                style: { color: 'var(--dsw-alias-label-caption)' },
              }, '·'))
            }
            children.push(h('span', {
              key: `label-${item.id}`,
              style: { color: 'var(--dsw-alias-label-secondary)' },
            }, item.label))
            children.push(h('span', {
              key: `value-${item.id}`,
              style: { color: percentColor(item.percent), fontVariantNumeric: 'tabular-nums' },
            }, item.percent === null ? '—' : `${item.percent}%`))
          }

          return h(ChipFrame, {
            title: lines.join('\n'),
            ariaLabel: `${t('aria', { summary })}. ${lines.slice(1).join('. ')}`,
            refreshing: state.refreshing,
            onClick: refresh,
          }, children)
        }

        ctx.slots.inject('conversation.input.left', () => ctx.slots.register({
          name: 'conversation.input.left',
          id: 'opencode-go-usage',
          order: CHIP_ORDER,
          label: 'OpenCode GO usage',
        }, UsageChip))
      },
    }
  },
})
