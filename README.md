# @ionaryu/dsh-opencode-go-usage

Shows how much of your OpenCode GO plan is used, as one small chip in the
composer tool row of the DeepSeek Harness Web GUI — right of the access-mode
control, on the same line as the model selector and the send button.

```
● used 5h 2% · 7d 6% · 30d 31%
```

## What it shows

- **The dot** stays gray while everything is healthy, turns amber when a
  window reaches 80% or the reading goes stale, and red at 95%.
- **The percentages** are the share already used, in the three windows the
  gateway reports: 5-hour rolling, weekly and monthly. Ink follows the same
  thresholds, and stays in the row's normal text color below 80%.
- **Hover** the chip for a native tooltip with each window's reset countdown.
- **Click** it to read again immediately, bypassing the 30-second Host cache.
  The chip fades while the read is in flight.
- **It reads on its own** every 60 seconds, and again when the tab becomes
  visible.
- **With no reading to show** it collapses to a small `—` chip instead of
  disappearing: gray when no key is configured, red when the gateway call
  failed, with the reason and the age of the last reading in the tooltip.

## Where the key comes from

You do not paste a key. The Host half resolves the one this profile already
uses, in this order:

1. this plugin row's `apiKeyEnv`;
2. the `apiKeyEnv` of your `opencode-go` model route in **Settings → Models**
   (normally `OPENCODE_GO_API_KEY`);
3. the credential references `OPENCODE_GO_API_KEY`, then `OPENCODE_API_KEY`,
   including ambient environment variables;
4. the `llm-pi-ai/opencode-go` login credential, if you signed in instead.

The Host calls `GET https://opencode.ai/zen/go/v1/usage` from this machine. The
browser only reads the same-origin route `/dsh-opencode-go-usage/usage`, which
returns percentages and reset times — never the key.

## Install

```bash
dsh plugin --profile web add @ionaryu/dsh-opencode-go-usage
```

Restart `dsh web` (or reload the page). There is nothing else to configure.

Supports DSH 0.3.x from `0.3.0-rc.1` and DSH 0.4.x from `0.4.0-alpha.1`, verified through `0.4.0-alpha.2`.

## Configuration

Every key is optional and lives in the plugin row's `config`:

| Key | Default | Meaning |
|---|---|---|
| `baseUrl` | `https://opencode.ai/zen/go` | Gateway address, without `/v1` |
| `apiKeyEnv` | empty | Credential reference tried first |
| `cacheMs` | `30000` | Host-side reading cache |
| `refreshMs` | `60000` | Browser poll interval (minimum 15s) |
| `timeoutMs` | `20000` | Upstream request timeout |
| `staleMs` | `900000` | How long a failed refresh keeps serving the last reading |

## Limitations

- Percentages only: no cost attribution, budgets or billing history.
- One key at a time. Switching keys takes effect on the next read.
- When the gateway is unreachable, the chip keeps showing the last reading for
  up to 15 minutes and says how old it is.

## License

MIT
