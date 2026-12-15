# @owenzhao_is_here/dsh-minimax-usage

简体中文 | [English](./README.md)

> [DSH 插件总览](https://owenzhao.github.io/dsh-plugins/) · 我的 DeepSeek Harness 插件合集

在 DSH 输入框的模型名旁显示 MiniMax 用量。

![DSH 输入框里的 MiniMax 用量徽章和展开的明细卡片](docs/screenshot.png)

*macOS 真机截图：MiniMax 用量徽章与明细。*

## 它做什么

MiniMax 编程套餐的额度不在 DSH 的会话日志里，所以切换到 MiniMax 之后，DSH 界面看不到任何
"还剩多少" 的信息。这个插件补上这一段：

- 输入框模型名旁常驻一个小徽章，显示当前 5 小时窗口**已用**的百分比，并按用量变色（< 50% 绿、
  < 80% 黄、≥ 80% 红）。
- 点一下展开卡片，和 MiniMax Code 的显示一致：

  ```
  5 小时限额        已用 30%
  2小时6分后重置    总额 100%
  周限额            无限制
  ```

**切到别的模型时**，徽章不会消失，而是换成另一种样子：虚线边框 + 和输入框里模型名同样深的次级文字，内容从"已用百分比"换成
**距下一次重置的倒计时**（例如 `1小时55分`），卡片里也会多一行"当前模型"和一句提示——因为那时候
这条限额根本没有在被消耗。这样你盯着第三方模型干活时，也能知道 MiniMax 额度什么时候回满，
到时候再切回去。

数据来自 MiniMax 开放平台的 `GET https://api.minimaxi.com/v1/coding_plan/remains`，每 60 秒
刷新一次；点开卡片时会立刻再拉一次。当前模型取自会话自己的 `modelSelection` 投影，所以你手动
换模型时徽章会立刻跟着变。

窗口重置的那一刻，插件会在那一刻立刻再拉一次额度，所以倒计时不会停在 0 分钟，而是直接跳到
新窗口剩下的时间。卡片里的限额也始终按 MiniMax Code 的口径写：每天最后一个窗口会被当天的
日切截短（20:00 开的那个窗口在午夜结束，API 报出来是 4 小时），但套餐本身还是 5 小时限额。

## 安装

插件需要 DSH 凭据缝里的 `MINIMAX_CN_API_KEY`（就是 `~/.dsh/.credentials.yaml` 里那把 key，
和 `minimax-cn` 这条 provider 路由用的是同一把）。

```bash
cd ~/.dsh/profiles/desktop
pnpm add link:/absolute/path/to/dsh-plugin-minimax-usage
```

然后把插件加进 profile 的 bundle：

```json
{
  "dsh": {
    "profile": {
      "bundles": ["@deepseek-ai/dsh-base", "@deepseek-ai/dsh-web-app", "@owenzhao_is_here/dsh-minimax-usage"]
    }
  }
}
```

重启 DSH 桌面端后，输入框右侧、模型名左边会出现徽章。

## 配置

| 字段 | 默认值 | 说明 |
| --- | --- | --- |
| `pollIntervalMs` | `60000` | 后台轮询间隔 |
| `timeoutMs` | `10000` | 单次请求超时 |
| `endpoint` | `https://api.minimaxi.com/v1/coding_plan/remains` | 额度接口 |
| `credentialRef` | `MINIMAX_CN_API_KEY` | 取 key 的凭据引用名 |

```yaml
- name: "@owenzhao_is_here/dsh-minimax-usage"
  config:
    pollIntervalMs: 30000
```

## 已知边界

- **积分**那一行（MiniMax Code 里显示的账户积分）没有公开接口，API key 也拿不到，所以这里不显示。
- 只覆盖中国区套餐（`api.minimaxi.com`）。国际区把 `endpoint` 换成
  `https://api.minimax.io/v1/coding_plan/remains` 即可。
- 用量数字来自 MiniMax 自己，DSH 不参与计算。

## 许可

MIT
