# HCB 0.3.0-rc.2 运行时实测切片（MVP）

> **发布状态（2026-12-15）**：GitHub https://github.com/PerryLink/dsh-hcb-runtime-matrix 已发布（tag v0.1.0）；npm https://www.npmjs.com/package/dsh-hcb-runtime-matrix 尚未发布（首版 bootstrap 需要有效 npm token 或网页手动发布；OIDC 需包已存在）。本文中“未发布/未 push”是 MVP 定稿时的历史表述。


> 运行时间：2026-12-14 23:30:50–23:33:21（Asia/Shanghai）  
> 目标：把 HCB 数据从「0.2.2-rc.3 / 0.3.0 为 0 行」推进到 **0.3.0-rc.2 的真实 install + dump + boot 行**，每行带可复算证据哈希。  
> 结果：**26 行真实结果 = 19 个 core 全部通过 + 7 个对照行（6 个预期失败、1 个 stale-tag 通过）**；0 次模型/API 调用；未发布、未 push、未改宿主 checkout、未把真实 `~/.dsh` 当作 DSH_HOME。

## 1. 结果一句话

- **19/19 core 行**：`dsh plugin add` → `--dump-config` 层出现 → web boot 启动行出现（Loader tree 完整挂载）全部成功。
- 覆盖 **6 个官方 bundle**（feishu / notion / tencent-docs / subagent-codex / timeline / wecom）、**11 个社区高下载 bundle**（npm 周下载 4.3 万–69 万）、**2 个 HCB roster 插件**（dsh-auto-review / dsh-memento）。
- **7 个对照行**记录真实边界路径：5 个高下载社区包裸名安装被 pnpm release-age 解析到旧版、旧版 `engines.dsh` 拒绝 0.3.0-rc.2（同包钉到 latest 后全部通过）；1 个 pnpm 构建脚本审批门（tencent-meeting）；1 个官方 `latest` dist-tag 陈旧（notion 裸名装到 0.2.3-alpha.1 却能通过并 boot）。
- 证据：`evidence/` 下 166 个文件、192 个 SHA-256 已由 `node verify.mjs` 复算通过；`matrix.json` 记录每步命令、耗时、状态、错误、层行号与哈希。

## 2. 环境与重要说明（为什么需要 `--bootstrap-runtime`）

| 项 | 实测值 |
|---|---|
| DSH 运行时 | `0.3.0-rc.2` |
| Node / npm / pnpm | `v24.22.3` / `11.19.1` / `12.21.0` |
| OS | `linux 6.6.114.1-microsoft-standard-WSL2 x64` |
| npm registry | `https://registry.npmmirror.com` |
| 隔离方式 | 每行独立 `DSH_HOME=<mkdtemp>/rows/<id>/dsh-home`，cwd 为空临时目录 |
| 模型调用 | 无；子进程环境已移除 `DEEPSEEK_API_KEY` / `OPENAI_API_KEY` 等模型 key |

**宿主 `dsh` 的真实缺陷（本次实测）**：本机 `dsh`（`/mnt/c/Users/zzhdz/AppData/Roaming/npm/dsh`，`--version` = `0.3.0-rc.2`）是 Windows npm 安装，在 WSL 下：

- `--dump-config` 可用（在临时 profile 上验证过）；
- 一旦进入需要解析/加载插件模块的 boot 或 `--dump-config-schema`，立即失败：

```text
Error: No usable native binding found for node-addon-require-builtin-linux-x64-gnu (auto)
dsh: fatal uncaught exception: Error: dsh: host preparation failed: No usable native binding found for node-addon-require-builtin-linux-x64-gnu (auto)
```

原因是该 npm 安装只带了 `node-addon-require-builtin-win32-x64-msvc`，缺少 Linux 可选原生包；这不是插件的问题，也不能靠改插件绕过。

因此 `run.mjs` 支持 `--bootstrap-runtime`：在临时 workdir 用 npm 安装**同一个公开包** `@deepseek-ai/dsh@0.3.0-rc.2`（Linux 原生依赖齐全），再执行全部 install/dump/boot。本次运行：

- bootstrap 命令：`npm install --no-audit --no-fund --prefix <workdir>/runtime @deepseek-ai/dsh@0.3.0-rc.2`
- 耗时 47.9s（665 packages，日志里 npm 自报 `added 665 packages in 48s`），日志原文 `evidence/runtime-install.log`，SHA-256 `d56ef6f8f25a7f2bc8a52962c0e2ec93adacb1e93c1434a18c345951cf02ea62`
- 该临时目录在运行结束后清理（`matrix.json` 里 `runtime.bin` 指向它，属正常）
- **没有修改** `/home/yy/deepseek-harness`、全局 npm 安装或真实 `~/.dsh`；宿主 checkout 的 `git status` 与开工前一致（仅原有的 3 个已修改文件）。
- 若你的环境里 `dsh` 本身能正常 boot，可直接 `node run.mjs --runtime-bin "$(command -v dsh)"`，不需要 bootstrap。

## 3. 方法：每一行做了什么

对 `plugins.json` 中每个插件，新建独立临时 `DSH_HOME` 和空 cwd，然后：

1. **profile-init**：`dsh --profile hcb --from-default-profile web --dump-config`（从出厂 `web` 模板初始化，不启动）。
2. **install**：`dsh plugin --profile hcb add <spec> [--allow-build=<pkg>]`。  
   从 profile 的 `package.json` 读 `dsh.profile.bundles`（确认已启用），从 `node_modules/<pkg>/package.json` 读实际安装版本、`dsh.bundle`、`engines`、DSH peers。  
   `--allow-build` 只对 `plugins.json` 明确声明 `allowBuilds` 的行使用（当前只有 feishu → `@larksuite/cli`），并记录在该行 `install.allowBuilds`。
3. **dump**：`dsh --profile hcb --dump-config`。断言输出中出现 `# == <package>` 层头（`dump.layerPresent=true`）及插件行；保存 `dump-config.yml` 并计算哈希。
4. **boot**：`dsh --profile hcb --no-open --port 0`，等待 stdout 出现 `dsh web: http://…`（CLI 文档明确：该启动行在**完整 Loader tree 挂载后**打印），保持 1.5s 稳定窗口且进程仍存活 → `ok`，随后 SIGTERM 优雅关闭；如失败则收集 `$DSH_HOME/logs/startup-*.log` 诊断。  
   - 这是比 `--dump-config` 更强的检查：`--dump-config` **不导入**插件模块，boot 才会真正做模块解析与 Loader 挂载。  
   - 启动 URL 中的一次性 token、Bearer、常见 API key 形状在写证据前脱敏。
5. **证据**：`evidence/<id>/` 保存 `install.log`、`dump-config.yml`、`boot.log`、`profile-package.json`、`pnpm-workspace.yaml`、`plugin-package.json`、`row.json`（失败时另有 `startup-diagnostics.log`）。`matrix.json` 汇总每项 SHA-256 与 `evidenceDigest`。

**状态口径**：

- `install`：`ok` / `failed` / `timeout`；`failed` 时 `dump`、`boot` 记 `skipped`。
- `dump`：`ok`（exit 0 且层头存在；非 bundle 纯依赖允许无层）/ `layer-missing` / `failed`。
- `boot`：`ok`（启动行出现且稳定存活）/ `failed` / `timeout` / `skipped`。
- 行 `status`：`pass` = install+dump+boot 均 ok；`partial` = install ok 但 dump/boot 失败；`fail` = install 未成功。

## 4. 复跑命令

```bash
cd 04-build/dsh-gap-mvp-2026-12-15/hcb-030

# 本次产物的可复跑命令（在 WSL/Linux 下自动装 Linux 原生 0.3.0-rc.2 到临时目录；约 2.5 分钟）
node run.mjs --bootstrap-runtime

# 若本机 dsh 可正常 boot（不带 --bootstrap-runtime）
node run.mjs --runtime-bin "$(command -v dsh)"
node run.mjs                              # 等价：使用 PATH 上的 dsh（或 $HCB_DSH_BIN）

# 只看计划，不装包、不启动、不写输出目录
node run.mjs --dry-run
node run.mjs --dry-run --json

# 测试（纯函数 + dry-run CLI，不跑插件、不启动 dsh）
node --test run.test.mjs

# 复算 matrix.json 里所有证据哈希
node verify.mjs

# 只复跑几行并保留临时 DSH_HOME 供排查
node run.mjs --bootstrap-runtime \
  --only official-notion,community-mobile-plugin --keep-work
```

其他选项：`--plugins <file>`、`--out <dir>`、`--no-boot`、`--install-timeout-ms`、`--dump-timeout-ms`、`--boot-timeout-ms`、`--boot-settle-ms`、`--strict`（任一 core 非 pass 则 exit 1）、`--help`。  
`--bootstrap-runtime` 与 `--runtime-bin` 互斥；`--runtime-bin` 也可指向 `.js` 入口（脚本会自动用 `node` 执行）。

## 5. 结果：core 19 行（全部 pass）

| 行 ID | 实际安装 `plugin@version` | install | dump（层行号） | boot（启动行耗时） | status | evidenceDigest 前 12 位 |
|---|---|---|---|---|---|---|
| official-feishu | `@deepseek-ai/dsh-feishu@0.3.0-rc.2` | ok (506ms) | ok (254ms, L1420) | ok (2515ms) | pass | `4d77138c571a` |
| official-notion | `@deepseek-ai/dsh-notion@0.3.0-rc.2` | ok (505ms) | ok (196ms, L1420) | ok (2285ms) | pass | `4a0bb0c3b78c` |
| official-tencent-docs | `@deepseek-ai/dsh-tencent-docs@0.3.0-rc.2` | ok (471ms) | ok (236ms, L1420) | ok (2811ms) | pass | `c10f02d29d1e` |
| official-subagent-codex | `@deepseek-ai/dsh-subagent-codex@0.3.0-rc.2` | ok (494ms) | ok (185ms, L1420) | ok (2214ms) | pass | `e9b859995d8e` |
| official-timeline | `@deepseek-ai/dsh-timeline@0.3.0-rc.2` | ok (615ms) | ok (252ms, L1420) | ok (2460ms) | pass | `874bdd2d99ab` |
| official-wecom | `@deepseek-ai/dsh-wecom@0.3.0-rc.2` | ok (704ms) | ok (178ms, L1420) | ok (2133ms) | pass | `ecea4ce69d6e` |
| community-mobile-plugin | `dsh-mobile-plugin@0.5.187` | ok (827ms) | ok (184ms, L1420) | ok (2515ms) | pass | `fef83dcd9d61` |
| community-windows-mcp | `dsh-windows-mcp@0.2.23` | ok (478ms) | ok (155ms, L1420) | ok (2579ms) | pass | `ab280478d5d3` |
| community-tokenbank | `dsh-tokenbank@0.3.21` | ok (543ms) | ok (195ms, L1420) | ok (2670ms) | pass | `86fb186af32c` |
| community-cheso-design | `dsh-cheso-design@0.1.9` | ok (432ms) | ok (155ms, L1420) | ok (2020ms) | pass | `76a07abba201` |
| community-context | `dsh-context@0.95.1` | ok (534ms) | ok (208ms, L1420) | ok (2339ms) | pass | `bfb3efbe0a02` |
| community-union-search | `dsh-union-search@0.41.58` | ok (509ms) | ok (163ms, L1420) | ok (2481ms) | pass | `fa1a88642315` |
| community-prime-memory | `dsh-prime-memory@0.32.2` | ok (486ms) | ok (165ms, L1420) | ok (2336ms) | pass | `afc306b10630` |
| community-perm-gate | `dsh-perm-gate@5.10.83` | ok (509ms) | ok (150ms, L1455) | ok (2141ms) | pass | `a755fb93c332` |
| community-manage-session | `dsh-manage-session@2.1.8` | ok (467ms) | ok (160ms, L1420) | ok (1761ms) | pass | `af89e676fb75` |
| community-cost-meter | `dsh-cost-meter@1.9.115` | ok (421ms) | ok (148ms, L1420) | ok (1944ms) | pass | `685847a9fe95` |
| community-remote | `dsh-remote@1.6.10` | ok (447ms) | ok (160ms, L1420) | ok (1954ms) | pass | `043f2bd13891` |
| perrylink-auto-review | `dsh-auto-review@0.15.6` | ok (511ms) | ok (153ms, L1420) | ok (1922ms) | pass | `e7cdaec496a3` |
| perrylink-memento | `dsh-memento@0.5.35` | ok (448ms) | ok (154ms, L1420) | ok (1895ms) | pass | `d04615f74ebc` |

说明：

- dump 括号内是 `--dump-config` 耗时；`L1420`/`L1455` 是 `# == <package>` 层头在 dump 里的行号（web 模板基础树约 1419 行，插件层追加在末尾）。
- boot 括号内是 spawn→启动行的耗时（不含之后的 1.5s 稳定窗口与关闭）；boot 总 `durationMs` 为 3.4–4.5s（中位 3.9s）。
- 耗时统计（core，warm pnpm store）：install 421–827ms（中位 505ms）；dump 148–254ms（中位 165ms）；启动行 1761–2811ms（中位 2285ms）；整轮 151.1s（含 bootstrap 47.9s）。

### 选择口径（真实数据，不自造）

- 官方 6 个：`@deepseek-ai/dsh*` 中声明 `dsh.bundle` 的官方 connector / on-demand / optional bundle。**全部钉在 `0.3.0-rc.2`**，因为它们的 npm `latest` dist-tag 是旧的（见 §7-1）。
- 社区 11 个：npm search API `keywords:dsh-plugin` 按周下载排序头部；2026-12-14 观测周下载（`api.npmjs.org/downloads/point/last-week`，快照非实时）：
  - `dsh-windows-mcp` 693,849；`dsh-tokenbank` 417,132；`dsh-mobile-plugin` 365,121；`dsh-cheso-design` 181,992；`dsh-context` 115,958；`dsh-union-search` 98,933；`dsh-remote` 98,652；`dsh-prime-memory` 75,833；`dsh-perm-gate` 67,426；`dsh-manage-session` 57,620；`dsh-cost-meter` 42,857。
  - 全部钉到 2026-12-14 观测到的 latest 版本（见 §7-2：不钉会受 pnpm release-age 影响解析到旧版）。
- 2 个 HCB roster：`dsh-auto-review`（261★，2026-12-14 研究快照 / 2,161 周下载）、`dsh-memento`（147★，研究快照 / 1,440 周下载）——与 HCB 存量资产直接相关；同样钉到观测 latest。
- 为什么官方周下载不如社区高：`@deepseek-ai/dsh-timeline` 56,406、`dsh-subagent-codex` 24,669、feishu 2,151、wecom 1,570、notion 1,173、tencent-docs 1,110（周下载快照）——其 dist-tag 长期指旧版，用户默认安装拿不到 0.3.0-rc.2 构建。
- `dsh-remote` 先被当作不兼容候选，但核对 registry 发现 `1.6.10` 的 `engines.dsh` 已包含 `0.3.0-rc.2`，实测钉 1.6.10 也通过；因此把它放进 core，并把裸名（解析到 1.6.8、被拒）保留为对照行。

## 6. 对照行与真实失败原因（7 行）

| 行 ID | 测试 spec | 解析/尝试版本 | status | 真实结果 |
|---|---|---|---|---|
| control-remote-unpinned | `dsh-remote` | 1.6.8 | fail | 裸名解析到 1.6.8（而 latest 1.6.10 支持 0.3.0-rc.2）；1.6.8 的 `engines.dsh` 不含 0.3.0-rc.2，被 dsh 兼容检查拒绝，profile 已恢复。钉 1.6.10 的 core 行通过。 |
| control-tencent-meeting-build-gate | `@deepseek-ai/dsh-tencent-meeting@0.3.0-rc.2` | 0.3.0-rc.2 | fail | pnpm `ERR_PNPM_IGNORED_BUILDS`：`@tencentcloud/tmeet@1.1.3` 构建脚本未获批准；默认 CLI 路径失败（且失败后 `package.json` 残留该依赖、bundles 未启用，已记 warning）。 |
| control-notion-unpinned | `@deepseek-ai/dsh-notion` | 0.2.3-alpha.1 | pass | 裸名装到 npm `latest` 的旧版 0.2.3-alpha.1（旧包无 DSH peers，所以兼容检查放行），install/dump/boot 都过，但**不是 0.3.0-rc.2 构建**。 |
| control-cheso-design-unpinned | `dsh-cheso-design` | 0.1.6 | fail | 裸名安装解析到 0.1.6（latest 0.1.9）；0.1.6 的 `engines.dsh` 拒绝 0.3.0-rc.2；钉 0.1.9 的 core 行通过。 |
| control-union-search-unpinned | `dsh-union-search` | 0.41.4 | fail | 裸名解析到 0.41.4（latest 0.41.58）；`engines.dsh` 为 `<0.3.0-0` 被拒；钉 0.41.58 通过。 |
| control-manage-session-unpinned | `dsh-manage-session` | 2.1.4 | fail | 裸名解析到 2.1.4（latest 2.1.8）；被 `engines.dsh` 拒；钉 2.1.8 通过。 |
| control-cost-meter-unpinned | `dsh-cost-meter` | 1.9.112 | fail | 裸名解析到 1.9.112（latest 1.9.115）；被 `engines.dsh` 拒；钉 1.9.115 通过。 |

> 所有 7 个对照行的解析/attempted 版本都来自最终运行产物（`matrix.json` 的 `resolved.version` / `install.attemptedVersion`），不是手填。

## 7. 关键发现

1. **官方 bundle 的 npm `latest` dist-tag 陈旧**：feishu / notion / tencent-docs / timeline / wecom 的 `latest` 都是 `0.2.3-alpha.1`，subagent-codex 是 `0.0.1-rc.1`；但 registry 上存在 `0.3.0-rc.2` 构建（与 0.3.0-rc.2 宿主严格匹配）。裸名安装会静默拿到旧构建（对照行 notion 已验证：0.2.3-alpha.1 没有 DSH peers，能通过 engine 检查并 boot）——这是 HCB 必须区分「版本匹配」与「能启动」的原因。**建议 HCB 记录 resolved version，并建议官方修 dist-tag；测试时对官方包钉 `@0.3.0-rc.2`。**
2. **pnpm 12 的 release-age 解析会选旧版本**：不加版本时，pnpm 没有选 npm `latest`，而是选了较早版本。本次对照行观测到 5 个：`dsh-remote` 1.6.8（latest 1.6.10）、`dsh-cheso-design` 0.1.6（0.1.9）、`dsh-union-search` 0.41.4（0.41.58）、`dsh-manage-session` 2.1.4（2.1.8）、`dsh-cost-meter` 1.9.112（1.9.115）。这 5 个旧版的 `engines.dsh` 都拒绝 `0.3.0-rc.2`，而它们钉到 latest 后作为 core 行全部通过。安装日志中，精确钉版本会出现 `minimumReleaseAgeExclude` 条目（如 `dsh-mobile-plugin@0.5.187`），未钉版本的对照行没有；行为与 pnpm 的 minimum release-age 门控一致。**后果：若不钉版本/不记录 pnpm 解析结果，会把「工具链选了旧版」误判为「插件不支持 0.3.0」。**
3. **构建脚本审批门是真实摩擦点**：`@deepseek-ai/dsh-feishu@0.3.0-rc.2` 默认安装因 `@larksuite/cli` 被 pnpm 拦截而失败（`ERR_PNPM_IGNORED_BUILDS`）；显式 `--allow-build=@larksuite/cli` 后通过。`@deepseek-ai/dsh-tencent-meeting@0.3.0-rc.2` 因 `@tencentcloud/tmeet@1.1.3` 被同一门拒绝（对照行）。HCB 应把「是否需要 build 审批 / 被拦包名」纳入矩阵，而不是自动批准。
4. **本次样本没有「所有版本都不兼容」的插件**：最初怀疑的 `dsh-remote` 在 latest 1.6.10 已支持 `0.3.0-rc.2` 并实测通过；裸名失败是 release-age 选中 1.6.8 所致。这进一步说明裸名结果必须和 resolved version 一起解读。
5. **warnings 不能丢**：17 个 core 行带警告；22 个安装输出含 pnpm peer-dependency 警告；4 行（3 个 core + tencent-meeting 对照行）有 `Agent skills awaiting approval`。它们 install exit 0 且 boot ok，若只看 exit code/层存在会漏掉这些信号。
6. **`--dump-config` 不足以证明能装能跑**：它只做 YAML 组合、不导入插件模块；本次所有 boot 成功的行才证明模块可解析、Loader tree 可完整挂载。建议 HCB tested 层至少包含 boot（或等价的 Loader mount）。
7. **Linux 上 `dsh-windows-mcp` 也能安装并挂载**：0.2.23 在 Linux WSL 上 install/dump/boot 都过；这不代表 Windows 自动化功能可用（未测功能，仅证明 Loader 挂载不按平台拒绝）。

## 8. 局限（不要把这些行当成超出其含义的保证）

- **单机单 OS**：仅 WSL2 Linux x64、Node v24.22.3、pnpm 12.21.0、registry npmmirror；没有 Windows/macOS/其他发行版，不是 50×3 矩阵。
- **boot 不等于功能**：只验证 install + 层组合 + 模块解析 + Loader tree 完整挂载；不调用模型、不登录账号、不连接真实飞书/Notion/腾讯文档等 SaaS、不点击 UI、不执行工具。connector 的真实集成、需要凭据的行为、模型相关路径全部未测。
- **模板单一**：只测 `web` profile 模板；`headless` / `acp` / `sdk` 等未测。`dsh-windows-mcp` 等功能性插件只证明挂载。
- **选择偏差**：19 个 core 是按官方 bundle + 周下载头部 + HCB roster 选的，不是随机抽样或全量普查；周下载是 2026-12-14 快照，不是用户数；★ 数是研究快照。
- **时间/网络相关**：未钉版本的对照行解析结果会随 npm 发布和 pnpm release-age 窗口变化；core 行全部钉版本，因此 core 结果更稳定，但依赖 npm 上对应版本仍存在。安装耗时是 **warm pnpm store**（`/home/yy/.local/share/pnpm/store/v11`）下的值，冷缓存会更慢；bootstrap 47.9s 是本次网络下的值（前一次同命令约 28s，网络波动明显）。
- **构建脚本**：只为 feishu 显式批准了 `@larksuite/cli`；未审查其脚本内容；其他需要 build 的插件可能同样需要审批（tencent-meeting 即一例）。
- **宿主 dsh 环境限制**：本机全局 `dsh` 在 WSL 下不能 boot（缺 Linux 原生 addon），所以本次 boot 用的是同版本 Linux-native npm 安装的临时副本；`matrix.json` 的 `runtime.source=bootstrap-npm` 如实记录。`--bootstrap-runtime` 需要网络访问 npm registry。
- **`~/.dsh` 说明**：runner 所有 dsh 调用都显式设置临时 `DSH_HOME`（`--version` 探测也先设临时 home，并实测不会写 HOME）；证据里没有真实 `~/.dsh` 路径。但本机真实 `~/.dsh` 属于正在运行的宿主 GUI，宿主自身在会话期间可能写入它，和本 runner 无关。
- **证据可分享性**：证据含本地临时路径、插件 `package.json`（描述/依赖等）与安装日志；启动 token 已脱敏。对外分享前仍建议浏览一遍（日志可能含插件输出）。
- **未覆盖**：CVE/安全审计、supply chain、许可证、签名、真实功能基准、性能基准；这些不在 MVP 范围。

## 9. 文件清单与校验

| 文件 | 说明 |
|---|---|
| `run.mjs` | 可复跑 runner：临时 DSH_HOME / 安装 / dump / boot / 证据 / matrix 输出；支持 `--dry-run`、`--only`、`--no-boot`、`--bootstrap-runtime`、`--runtime-bin` |
| `plugins.json` | 输入插件列表（26 条：19 core + 7 control），含选择口径、allowBuilds、2026-12-14 观测数据；`sha256 = f526cbe7313fd11ef660bb14ccb7f3ad3a5b6a314e27ce90526f16e0b00bbeb8` |
| `matrix.json` | 26 行结果 + 环境 + 方法 + 每行耗时/错误/证据哈希；`sha256 = 4b354a0bd8a13aecb4eb76103b7deb8956bc9e4ea671a26d1089fb028d98cdea` |
| `evidence/` | 166 个证据文件（每行 `install.log` / `dump-config.yml` / `boot.log` / manifests / `row.json`；另有 `runtime-install.log`），约 1.5MB |
| `run.test.mjs` | 14 项测试（纯函数 + dry-run CLI），`node --test run.test.mjs` 全过 |
| `verify.mjs` | 复算 `matrix.json` 中 166 个文件 / 192 个哈希与 summary；本次 `OK — 26 rows, 166 evidence files / 192 hashes verified; 19 core rows (19 pass), 7 controls` |
| `package.json` | 便捷 scripts：`npm test` / `npm run dry-run` / `npm run matrix` / `npm run verify` |
| `README.md` | 本文件 |

完整哈希位于 `matrix.json`；每个 `evidence/<id>/row.json` 是该行自包含快照（不含 `rowJson` 字段；其哈希记录在 `row.evidence.rowJson`）。  
复算：`node verify.mjs`（只读；任何文件被改动或缺失都会非零退出）。

## 10. 下一步（给 HCB / 0.3.0 数据落地）

1. 把这 19 行作为 HCB「0.3.0-rc.2 tested」种子写入矩阵/feed（原数据 0.3.0 为 0 行）；保留 evidence SHA-256 与 boot 断言。
2. 在 HCB 字段中显式增加：`resolvedVersion`、`pinnedSpec`、`releaseAgeResolvedOldVersion`（对照行证据）、`buildScriptsApproved`、`blockedBuildScripts`、`warnings`、`bootTemplate`。
3. 扩到 50 插件 × 3 宿主（Linux/Windows/macOS）与更多模板（headless/sdk）；补真实功能 smoke 与可复算 badge。
4. 在 HCB 报告里建议生态侧修：官方 bundle 的 npm `latest` dist-tag；清理旧版本/部分包仍写死 `<0.3.0-0` 或只列到 rc.1 的 `engines.dsh`（release-age 选中旧版时会直接拒绝 0.3.0-rc.2）；把 build 审批要求写进插件文档。
