# @owenzhao_is_here/dsh-minimax-usage

[简体中文](./README.zh.md) | English

> [DSH Plugins](https://owenzhao.github.io/dsh-plugins/) · my DeepSeek Harness plugin collection

Show MiniMax usage next to the model name in the DSH composer.

![The MiniMax usage chip in the DSH composer with its details card open](docs/screenshot.png)

*Real macOS app screenshot: the MiniMax usage chip and details card.*

## What it does

MiniMax's coding plan meters its own quota, and none of that lives in the DSH session log — so
after switching to MiniMax the app shows no "how much is left" at all. This plugin fills that
gap:

- A quiet chip beside the model name reports the share of the current five-hour window already
  spent, coloured by usage (< 50% green, < 80% amber, ≥ 80% red).
- Clicking it opens a card with the same numbers MiniMax Code shows:

  ```
  5 小时限额        已用 30%
  2小时6分后重置    总额 100%
  周限额            无限制
  ```

**On any other model** the chip stays but changes shape: dashed border, secondary text as deep as
the model name beside it, and the
countdown to the next reset (`1小时55分`) in place of the spent percentage. The card gains a
"当前模型" row and says that the limit is not moving — because it is not: that route does not
spend the MiniMax plan. So while you work on a third-party model you can still see when the
MiniMax window refills and switch back.

The numbers come from MiniMax's `GET https://api.minimaxi.com/v1/coding_plan/remains`, polled
every 60 seconds and refreshed the moment the card opens. The current model comes from the
session's own `modelSelection` projection, so the chip follows a manual model switch at once.
If DSH's process-wide proxy refuses the connection, the quota request retries once directly.
A failed read also retries by itself, from 2 seconds and doubling up to the normal poll
interval, so the chip recovers without a click.

When the window rolls over, the plugin asks for a fresh quota at that exact moment, so the
countdown jumps straight to the new window instead of parking at zero. The card also always
names the plan's own limit: the daily reset cuts the last window of the day short (the one
starting at 20:00 ends at midnight, so the API reports four hours), but the plan is still a
five-hour limit.

## Install

```sh
dsh plugin --profile <profile> add @owenzhao_is_here/dsh-minimax-usage
```

Or open **Plugins → Install** in DSH and enter the package name.

The plugin reads `MINIMAX_CN_API_KEY` from the DSH credential seam — the same key the
`minimax-cn` provider route uses, stored in `~/.dsh/.credentials.yaml`.

Restart the DSH desktop app; the chip appears left of the model name in the composer.

## Configuration

| Field | Default | Meaning |
| --- | --- | --- |
| `pollIntervalMs` | `60000` | Background poll interval |
| `timeoutMs` | `10000` | Per-request timeout |
| `endpoint` | `https://api.minimaxi.com/v1/coding_plan/remains` | Quota endpoint |
| `credentialRef` | `MINIMAX_CN_API_KEY` | Credential reference holding the key |

```yaml
- name: "@owenzhao_is_here/dsh-minimax-usage"
  config:
    pollIntervalMs: 30000
```

## Known limits

- The **credits** row (账户积分 in MiniMax Code) has no public endpoint, and an API key cannot
  read it, so this plugin leaves it out.
- Only the China-region plan is covered (`api.minimaxi.com`). Point `endpoint` at
  `https://api.minimax.io/v1/coding_plan/remains` for the global region.
- The figures are MiniMax's own; DSH computes nothing here.

## License

MIT
