# @ionaryu/dsh-opencode-go-usage

OpenCode GO 套餐用量（5 小时 / 每周 / 每月）显示在输入框工具行里，访问模式控件右侧。

```bash
dsh plugin --profile web add @ionaryu/dsh-opencode-go-usage
```

安装后重启 dsh web（或刷新页面）。入口就在输入框那一行，不需要额外设置：密钥沿用
`opencode-go` 模型路由已经配好的那把。

## 显示什么

```
● used 5h 1% · 7d 6% · 30d 31%
```

- 圆点：正常为灰色；任一窗口 ≥95% 为红色；≥80% 或读数变旧时为琥珀色。
- 百分比：<80% 次要文字色，≥80% 琥珀，≥95% 红。
- 悬停：原生提示里列出三个窗口各自的重置倒计时。
- 点击：跳过 Host 端 30 秒缓存，立即重新读取；读取中整枚标签变淡。浏览器每 60 秒自动轮询，切回标签页时也会刷新。
- 没有读数时显示一个 `—` 标签：未配置密钥为灰点，接口报错为红点，原因和上次读数的年龄都在提示里。

## 密钥从哪来

插件不要求你再填一遍 key，按下面的顺序取第一把可用的：

1. 本行配置的 `apiKeyEnv`；
2. `设置 → 模型` 里 `opencode-go` 路由的 `apiKeyEnv`（默认就是 `OPENCODE_GO_API_KEY`）；
3. 凭据服务里的 `OPENCODE_GO_API_KEY`、`OPENCODE_API_KEY`（含环境变量回退）；
4. `llm-pi-ai/opencode-go` 登录凭据记录。

Host 端直接请求 `GET https://opencode.ai/zen/go/v1/usage`，浏览器只访问同源路由
`/dsh-opencode-go-usage/usage`，返回体里只有百分比和重置时间，没有密钥。

## 配置

都在本插件行的 `config` 里，全部可省略：

| 键 | 默认 | 说明 |
|---|---|---|
| `baseUrl` | `https://opencode.ai/zen/go` | 网关地址（不含 `/v1`） |
| `apiKeyEnv` | 空 | 优先使用的凭据引用名 |
| `cacheMs` | `30000` | Host 端读数缓存 |
| `refreshMs` | `60000` | 浏览器轮询间隔（最小 15 秒） |
| `timeoutMs` | `20000` | 上游请求超时 |
| `staleMs` | `900000` | 刷新失败后仍展示上次读数的时长 |

## 限制

- 只读百分比，不做费用归因、预算或历史账单。
- 一次只覆盖一把 key；切换 key 后下一次读取即生效。
- 官方网关不可达时，15 分钟内继续展示上次读数并标注为旧的。
