# HCB 0.3.0-rc.2 运行时实测矩阵（83 行）

> **已并入 HCB / 保留为上游数据（2026-12-17）**：本仓 0.3.0-rc.2 的 83 行 `matrix.json`、`plugins.json` 与 `evidence/` 已按 `name@version` 原样并入 [PerryLink/dsh-hcb](https://github.com/PerryLink/dsh-hcb) 的 `data/runtime/0.3.0-rc.2/`（含 provenance、逐文件 SHA-256 与状态）。0.3.0-rc.3 的同清单 83 行复跑结果保存在本仓 `runs/0.3.0-rc.3/`，并同步并入 HCB 的 `data/runtime/0.3.0-rc.3/`。本仓继续作为**上游 runner 与数据源**保留；本仓根的 `matrix.json`/`evidence/` 仍是 0.3.0-rc.2 的原始 83 行，不改写为 rc.3。HCB 中的“声明兼容矩阵”（143 行、latestHost=0.2.2-rc.3）与“runtime-tested 数据”是两层，只有 7 个名字重叠且没有相同 `name@version`，不宣称 143 行都已验证。详见下方 §0 与 HCB 的 `data/runtime/index.json`。
>
> **发布状态（2026-12-21）**：GitHub https://github.com/PerryLink/dsh-hcb-runtime-matrix 已发布（最新 tag v0.1.2）；npm https://www.npmjs.com/package/dsh-hcb-runtime-matrix 已发布（2026-12-21 bootstrap）。**本目录 2026-12-15 的 83 行扩展已推送至 GitHub main（npm 已发布）**；后续发布流程见 PUBLISHING.md。
>
> 运行时间：原 MVP 2026-12-14 23:30:50–23:33:21（Asia/Shanghai）；本次扩展 **2026-12-15 18:18:56–18:26:28**（整轮 7m22s，含 bootstrap 32.6s）  
> 目标：把 HCB 的 0.3.0-rc.2 真实 install + dump-config + boot 数据从 26 行扩展到 ≥60 行，每行带可复算证据。  
> 结果：**83 行真实结果 = 76 core（73 pass、2 pass-install-dump、1 fail）+ 7 对照行（3 pass、4 fail）**；install ok 78/83，所有 install 成功且声明 `dsh.bundle` 的 76 行都成功 boot（bootFailed=0，partial=0）；0 次模型/API 调用；已推送 GitHub main（npm 已发布）、未改宿主 checkout、未把真实 `~/.dsh` 当作 DSH_HOME。

<!-- automd:npm-downloads -->
> npm 累计下载量：**323**（2026-12-21 至 2026-12-21，[官方 API 核验](https://api.npmjs.org/downloads/point/2026-12-21:2026-12-21/dsh-hcb-runtime-matrix)；npm 官方口径，含 CI/镜像/爬虫）
<!-- /automd:npm-downloads -->

## 0. 已并入 HCB 与 0.3.0-rc.3 复跑（2026-12-17）

- **并入 HCB**：0.3.0-rc.2 的 83 行 `matrix.json` / `plugins.json` / 567 个证据文件已原样复制到 HCB `data/runtime/0.3.0-rc.2/`；HCB 侧由 `scripts/import-runtime.mjs` 先校验再导入，并写入 `provenance.json` 与 `data/runtime/index.json`。rc.2 的矩阵、证据和状态字节不变，没有被改写成 rc.3。
- **rc.3 复跑**：同一份 83 行清单在 DSH `0.3.0-rc.3` 上重跑（官方 31 个 spec 重新钉到 `@0.3.0-rc.3`，含 `control-tencent-meeting-build-gate`；社区/PerryLink/HCB 行沿用 2026-12-15 的钉版本以便对照）。输入在 `plugins.0.3.0-rc.3.json`，完整输出在 `runs/0.3.0-rc.3/`，并同步并入 HCB 的 `data/runtime/0.3.0-rc.3/`。
- **命令**：`node run.mjs --bootstrap-runtime --dsh-version 0.3.0-rc.3 --plugins runs/0.3.0-rc.3/plugins.json --out runs/0.3.0-rc.3 --checkpoint --install-timeout-ms 120000`。运行窗口 2026-12-17 04:42:12–04:48:58 UTC；`runDurationMs=394012`（6m34s，bootstrap 32057ms）。环境：Node v24.22.3 / npm 11.19.1 / pnpm 12.21.0 / WSL2 Linux x64 / npmmirror。
- **结果**：83 行（76 core + 7 control），install ok 77，dump ok 77，boot ok 75（bootFailed=0，bootSkipped=8），**pass=75、pass-install-dump=2、partial=0、fail=6**；corePassed=70/76。证据 564 个文件 / 4,823,233 bytes，`node verify.mjs --matrix runs/0.3.0-rc.3/matrix.json` 复算 647 个哈希通过。
- **6 个 fail**：`community-remote`（`dsh-remote@1.6.10` 的 `engines.dsh` 不含 rc.3）、`control-remote-unpinned`（裸名解析到 1.6.11，同样被拒）、`control-tencent-meeting-build-gate`（rc.3 的构建审批门仍拦 `@tencentcloud/tmeet@1.1.3`）、`official-cua-mcp`（构建审批门仍拦 3 个包）、`community-agent-compare`（4.0.0 只声明到 rc.2）、`community-ops`（0.5.8 只声明到 rc.2）。**0 次 boot 失败/超时**。
- **相对 rc.2 的变化**：30 个官方 bundle 由 rc.2 改钉 rc.3（29 pass + cua-mcp fail）；状态变化 5 行：`community-remote` pass→fail、`community-agent-compare` pass→fail、`community-ops` pass→fail、`control-union-search-unpinned` fail→pass（裸名解析到 0.41.81）、`control-cost-meter-unpinned` fail→pass（裸名解析到 1.9.117）。`control-manage-session-unpinned` 裸名解析到 2.1.62 仍 pass；`control-notion-unpinned` 仍解析到 0.2.3-alpha.1 且 pass。
- **rc.3 默认行为变化**：DSH 0.3.0-rc.3 起 CUA 默认开启，Chat preset 收紧为 web search/fetch（见 DSH 0.3.0-rc.3 的 computer-use 文档与源码）。本次只做 install+dump-config+web boot：75 个可 boot 行全部通过；`official-cua-mcp` 自身仍是安装审批门失败，所以这轮没有对 CUA 功能作结论；Chat 模式未做交互测试。以上均按实际 boot 结果记录，不把默认开关变化推断成插件失败。
- **保留为上游**：本仓继续保存 runner、原始 rc.2 数据、rc.3 复跑输出与校验脚本；HCB 侧声明矩阵（143 行、latestHost 0.2.2-rc.3）没有因此重审，也不宣称已全部运行时验证。

## 1. 结果一句话

- **83 行全部有真实运行证据**：其中 76 core = 官方 30 + 社区 37 + 厂商 connector 1 + PerryLink/HCB roster 8；另有 7 个保留对照行。76 行 status=pass（install+dump+boot 全 ok），2 行 `pass-install-dump`（非 bundle 包：安装与配置组合 ok，无 layer、按设计跳过 boot），5 行 fail（4 个对照 + 官方 `dsh-cua-mcp` 的 build 审批门）。
- **本次新增 57 个插件行**（原 26 行插件定义全部保留，并在本次重新运行）：原 26 行的插件定义/钉版本不变，但证据与耗时由本次运行重新生成；对照行结果以本次为准（见 §6）。
  - **24 个官方 0.3.0-rc.2 bundle**：来自 0.3.0-rc.2 checkout 里声明 `dsh.bundle` 的 38 个包中尚未覆盖的**全部** 24 个（排除已覆盖的 6 个官方 core、1 个 tencent-meeting 对照、7 个 profile 模板包）。其中包含官方 connector `dsh-dingtalk`、`dsh-linear`，on-demand `dsh-subagent-claude-code`，以及 16 个 experimental bundle、5 个 optional bundle。
  - **27 个社区插件**：npm search API `keywords:dsh-plugin`（2026-12-15 观测）按周下载排序、去掉已覆盖后的 **top 26**（周下载 19,814–204,143）+ 腾讯官方 QQ connector `@tencent-connect/dsh-qqbot`。全部钉到观测到的最新版本。
  - **6 个 PerryLink/HCB roster**：`dsh-hcb`、`dsh-plugin-guide`、`dsh-locator`、`dsh-permission-rules`、`dsh-mcp-panel`、`dsh-session-sync`；加上原 2 个 HCB roster 行（auto-review/memento）共 8 行。
- **证据**：`evidence/` 下 567 个文件、4,849,872 bytes（约 4.63 MiB），650 个 SHA-256 已由 `node verify.mjs` 复算通过；`matrix.json` 记录每步命令、耗时、状态、错误、层行号与哈希。
- **测试**：`node --test run.test.mjs` 16 项全过（含 83 行输入清单校验、0.3.0-rc.3 输入清单校验、multiline 构建拦截解析、`--checkpoint` 参数与 registry `installArgs` 断言）。
- **耗时**：install 456–3895ms（中位 1046ms）；dump 131–248ms（中位 150ms）；启动行 1434–3692ms（中位 1850ms）；整轮 7m22s。

### 分组与状态

| 分组 | 行数 | pass | pass-install-dump | fail | 说明 |
|---|---|---|---|---|---|
| 官方 bundle（原 26 行 MVP） | 6 | 6 | 0 | 0 | 原 26 行插件定义，本次重新运行 |
| 官方 bundle（本次新增） | 24 | 23 | 0 | 1 | 本次新增真实运行行 |
| 社区高下载（原 26 行 MVP） | 11 | 11 | 0 | 0 | 原 26 行插件定义，本次重新运行 |
| 社区高下载（本次新增） | 26 | 25 | 1 | 0 | 本次新增真实运行行 |
| 社区厂商 connector（本次新增） | 1 | 1 | 0 | 0 | 本次新增真实运行行 |
| PerryLink/HCB roster（原 26 行 MVP） | 2 | 2 | 0 | 0 | 原 26 行插件定义，本次重新运行 |
| PerryLink/HCB roster（本次新增） | 6 | 5 | 1 | 0 | 本次新增真实运行行 |
| 对照行（保留） | 7 | 3 | 0 | 4 | 保留的 bare-name/build-gate/stale-tag 对照；结果随 release-age 窗口变化 |
| **合计** | **83** | **76** | **2** | **5** | |

## 2. 环境与 `--bootstrap-runtime`

| 项 | 实测值 |
|---|---|
| DSH 运行时 | `0.3.0-rc.2`（bootstrap 安装 `@deepseek-ai/dsh@0.3.0-rc.2`，32.6s） |
| Node / npm / pnpm | `v24.22.3` / `11.19.1` / `12.21.0` |
| OS | `linux 6.6.114.1-microsoft-standard-WSL2 x64` |
| npm registry | `https://registry.npmmirror.com`（仅 `official-linear` 用 `--registry=https://registry.npmjs.org`，见 §7-5） |
| 隔离方式 | 每行独立 `DSH_HOME=<mkdtemp>/rows/<id>/dsh-home`，cwd 为临时目录；运行结束清理（`workDirCleaned=true`） |
| 模型调用 | 无；子进程环境已移除 `DEEPSEEK_API_KEY` / `OPENAI_API_KEY` 等模型 key |
| 模板 / settle | `web` 模板；boot settle 1500ms |

**宿主 `dsh` 的真实缺陷（2026-12-14 实测，本次沿用 bootstrap 未改宿主）**：本机全局 `dsh`（`/mnt/c/Users/zzhdz/AppData/Roaming/npm/dsh`，`--version` = `0.3.0-rc.2`）是 Windows npm 安装，在 WSL 下：

- `--dump-config` 可用；
- 一旦进入需要解析/加载插件模块的 boot 或 `--dump-config-schema`，立即失败：

```text
Error: No usable native binding found for node-addon-require-builtin-linux-x64-gnu (auto)
dsh: fatal uncaught exception: Error: dsh: host preparation failed: No usable native binding found for node-addon-require-builtin-linux-x64-gnu (auto)
```

原因是该 npm 安装只带了 `node-addon-require-builtin-win32-x64-msvc`，缺少 Linux 可选原生包；这不是插件的问题，也不能靠改插件绕过。

因此本次同样使用 `run.mjs --bootstrap-runtime`：在临时 workdir 用 npm 安装同一个公开包 `@deepseek-ai/dsh@0.3.0-rc.2`（Linux 原生依赖齐全），再执行全部 install/dump/boot。本次运行：

- bootstrap 命令：`npm install --no-audit --no-fund --prefix <workdir>/runtime @deepseek-ai/dsh@0.3.0-rc.2`
- 耗时 32.6s，日志原文 `evidence/runtime-install.log`，SHA-256 `476eb191c23e3c9ff1c2aaa0d689f434c0ff8c6a4724b552be8501043f6fdeaa`
- 该临时目录运行结束后已清理（`matrix.json` 里 `runtime.bin` 指向它，属正常；`runtime.workDirCleaned=true`）
- **没有修改** `/home/yy/deepseek-harness`、全局 npm 安装或真实 `~/.dsh`；宿主 checkout 只读。
- 若你的环境里 `dsh` 本身能正常 boot，可直接 `node run.mjs --runtime-bin "$(command -v dsh)"`，不需要 bootstrap。

## 3. 方法：每一行做了什么

对 `plugins.json` 中每个插件，新建独立临时 `DSH_HOME` 和空 cwd，然后：

1. **profile-init**：`dsh --profile hcb --from-default-profile web --dump-config`（从出厂 `web` 模板初始化，不启动）。
2. **install**：`dsh plugin --profile hcb add <spec> [installArgs...] [--allow-build=<pkg>]`。  
   从 profile 的 `package.json` 读 `dsh.profile.bundles`（确认已启用），从 `node_modules/<pkg>/package.json` 读实际安装版本、`dsh.bundle`、`engines`、DSH peers。  
   `--allow-build` 只对 `plugins.json` 明确声明 `allowBuilds` 的行使用（当前只有 feishu → `@larksuite/cli`），并记录在该行 `install.allowBuilds`；其余行**不自动批准** build 脚本，被拦时如实记录 `blockedBuildScripts`。  
   `installArgs` 仅用于明确需要替代 registry 的行（本次：`official-linear` → `--registry=https://registry.npmjs.org`）。
3. **dump**：`dsh --profile hcb --dump-config`。断言输出中出现 `# == <package>` 层头（`dump.layerPresent=true`）及插件行；保存 `dump-config.yml` 并计算哈希。非 bundle 纯依赖（`dsh.bundle` 未声明）允许无层，记 `dump.ok` 并跳过 boot。
4. **boot**：`dsh --profile hcb --no-open --port 0`，等待 stdout 出现 `dsh web: http://…`（CLI 文档明确：该启动行在**完整 Loader tree 挂载后**打印），保持 1.5s 稳定窗口且进程仍存活 → `ok`，随后 SIGTERM 优雅关闭；如失败则收集 `$DSH_HOME/logs/startup-*.log` 诊断。  
   - 这是比 `--dump-config` 更强的检查：`--dump-config` **不导入**插件模块，boot 才会真正做模块解析与 Loader 挂载。  
   - 启动 URL 中的一次性 token、Bearer、常见 API key 形状在写证据前脱敏。
5. **证据**：`evidence/<id>/` 保存 `install.log`、`dump-config.yml`、`boot.log`、`profile-package.json`、`pnpm-workspace.yaml`、`plugin-package.json`、`row.json`（失败时另有 `startup-diagnostics.log`）。`matrix.json` 汇总每项 SHA-256 与 `evidenceDigest`。

**本次运行增强**：

- `--checkpoint`：每完成一行即把当前 `matrix.json` 写入磁盘并标记 `inProgress: true`；最终完成时写无 `inProgress` 的版本。若中途超时/中断，已完成行不会丢（本次运行正常完成，最终 `matrix.json` 无 `inProgress`）。
- `extractIgnoredBuilds`：从 pnpm 的换行输出中解析**完整**被拦截 build 脚本列表（例如 cua-mcp 的 3 个包），写入 `install.blockedBuildScripts`。
- 全量运行命令：`node run.mjs --bootstrap-runtime --checkpoint --install-timeout-ms 120000 --out .`（本次无任何 timeout）。

**状态口径**：

- `install`：`ok` / `failed` / `timeout`；`failed` 时 `dump`、`boot` 记 `skipped`。
- `dump`：`ok`（exit 0 且层头存在；非 bundle 纯依赖允许无层）/ `layer-missing` / `failed`。
- `boot`：`ok`（启动行出现且稳定存活）/ `failed` / `timeout` / `skipped`。
- 行 `status`：`pass` = install+dump+boot 均 ok；`pass-install-dump` = install+dump ok 但 boot 按设计跳过（非 bundle 或 `--no-boot`）；`partial` = install ok 但 dump/boot 失败；`fail` = install 未成功。
- 本次 `matrix.json` 的 `schema` 仍为 `hcb-runtime-matrix/0.3.0-mvp/1`（字段结构未变）；`plugins.json` schema 升为 `hcb-plugins/0.3.0/2`。

**选择口径（2026-12-15 观测）**：

- **官方 24 个新增**：在只读 checkout 的 `packages/*/package.json` 里按 `dsh.bundle` 统计共 38 个 bundle；原 26 行已覆盖其中 7 个（6 个官方 core + tencent-meeting 对照），7 个是 profile 模板（`dsh-base`、`dsh-web-app`、`dsh-headless`、`dsh-acp-app`、`dsh-sdk-app`、`dsh-sdk-minimal`、`dsh-sdk-preset`），剩余 24 个全部纳入。24 个包的 npm `latest` dist-tag 全部不是 `0.3.0-rc.2`（陈旧），因此统一钉 `@0.3.0-rc.2`；`observed.weeklyDownloads` 是 2026-12-15 的 npm 周下载快照。
- **社区 26 个新增**：npm search API `keywords:dsh-plugin`（2026-12-15，此查询 API 报 20,568 hits；按相关度取前 1,000 再按周下载排序）中，去掉已覆盖包后的周下载 top 26（19,814–204,143），全部钉到观测到的最新版本。另加 `@tencent-connect/dsh-qqbot@0.5.6`（腾讯官方 QQ connector，周下载 7,924；作为 `community-vendor-connector` 单独归类）。
- **PerryLink/HCB roster 6 个新增**：`dsh-hcb`（HCB 本体包）、`dsh-plugin-guide`、`dsh-locator`、`dsh-permission-rules`、`dsh-mcp-panel`、`dsh-session-sync`；与 HCB/标准/插件质量直接相关，钉到观测最新版本。
- **对照行 7 个**：沿用原 26 行中的 bare-name、stale-tag 与 build-gate 对照；本次结果随 pnpm release-age 窗口有变化（见 §6）。
- **版本有效性**：所有 core 行的 `resolved.version` 与 `requestedVersion` 完全一致（0 个不一致）；未钉版本的对照行才出现旧版本解析。

## 4. 复跑命令

```bash
cd 04-build/dsh-gap-mvp-2026-12-15/hcb-030

# 本次产物的可复跑命令（WSL/Linux 下自动装 Linux 原生 0.3.0-rc.2 到临时目录；约 7–8 分钟）
node run.mjs --bootstrap-runtime --checkpoint --install-timeout-ms 120000

# 0.3.0-rc.3 复跑（2026-12-17；约 7 分钟，官方 spec 已在 plugins.0.3.0-rc.3.json 中改钉 rc.3）
node run.mjs --bootstrap-runtime --dsh-version 0.3.0-rc.3 \
  --plugins runs/0.3.0-rc.3/plugins.json --out runs/0.3.0-rc.3 \
  --checkpoint --install-timeout-ms 120000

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

其他选项：`--plugins <file>`、`--out <dir>`、`--work-dir <dir>`、`--keep-work`、`--template <name>`、`--no-boot`、`--only <id,...>`、`--install-timeout-ms`、`--dump-timeout-ms`、`--boot-timeout-ms`、`--boot-settle-ms`、`--checkpoint`、`--strict`、`--help`。  
`--bootstrap-runtime` 与 `--runtime-bin` 互斥；`--runtime-bin` 也可指向 `.js` 入口（脚本会自动用 `node` 执行）。

## 5. 结果：83 行（全部已运行）

> 说明：`dump` 括号内是 `--dump-config` 耗时与 `# == <package>` 层头行号（web 模板基础树约 1419 行，插件层追加在末尾；因不同插件追加的层数不同，行号有 L1420/L1421/L1423/L1426/L1455 等）。`no layer` 表示包未声明 `dsh.bundle`、按纯依赖安装且无层。`boot` 括号内是 spawn→启动行耗时（不含之后的 1.5s 稳定窗口与关闭）；所有 pass 行 boot 总 duration 3,077–8,536ms（中位 3,578ms）。

### 5.1 官方 bundle 30 行（原 6 + 新增 24）

| 行 ID | 实际安装 `plugin@version` | install | dump（层行号） | boot（启动行耗时） | status | evidenceDigest 前 12 位 |
|---|---|---|---|---|---|---|
| official-feishu | `@deepseek-ai/dsh-feishu@0.3.0-rc.2` | ok (647ms) | ok (158ms, L1420) | ok (2116ms) | pass | `536f62a3527a` |
| official-notion | `@deepseek-ai/dsh-notion@0.3.0-rc.2` | ok (660ms) | ok (197ms, L1420) | ok (2286ms) | pass | `8f980fac8c15` |
| official-tencent-docs | `@deepseek-ai/dsh-tencent-docs@0.3.0-rc.2` | ok (594ms) | ok (163ms, L1420) | ok (1952ms) | pass | `bf7f5e3ac16e` |
| official-subagent-codex | `@deepseek-ai/dsh-subagent-codex@0.3.0-rc.2` | ok (589ms) | ok (160ms, L1420) | ok (2186ms) | pass | `35ee428fa61e` |
| official-timeline | `@deepseek-ai/dsh-timeline@0.3.0-rc.2` | ok (530ms) | ok (147ms, L1420) | ok (1926ms) | pass | `c1649c0ce546` |
| official-wecom | `@deepseek-ai/dsh-wecom@0.3.0-rc.2` | ok (586ms) | ok (184ms, L1420) | ok (1787ms) | pass | `52b7c8c9a617` |
| official-dingtalk | `@deepseek-ai/dsh-dingtalk@0.3.0-rc.2` | ok (507ms) | ok (141ms, L1420) | ok (1658ms) | pass | `4010ba26a8a6` |
| official-linear | `@deepseek-ai/dsh-linear@0.3.0-rc.2` | ok (1480ms) | ok (150ms, L1420) | ok (1663ms) | pass | `ab55d9b8e92d` |
| official-subagent-claude-code | `@deepseek-ai/dsh-subagent-claude-code@0.3.0-rc.2` | ok (2280ms) | ok (184ms, L1420) | ok (1763ms) | pass | `c94c4b5406f8` |
| official-session-auto-resume | `@deepseek-ai/dsh-session-auto-resume@0.3.0-rc.2` | ok (2377ms) | ok (138ms, L1420) | ok (1578ms) | pass | `f3b8563e5a89` |
| official-im-bundle | `@deepseek-ai/dsh-im-bundle@0.3.0-rc.2` | ok (1584ms) | ok (176ms, L1420) | ok (2396ms) | pass | `d942a00f2cee` |
| official-client-ui-sidechat | `@deepseek-ai/dsh-client-ui-sidechat@0.3.0-rc.2` | ok (1035ms) | ok (183ms, L1420) | ok (2411ms) | pass | `581803bb8e28` |
| official-client-ui-exec-host | `@deepseek-ai/dsh-client-ui-exec-host@0.3.0-rc.2` | ok (568ms) | ok (198ms, L1420) | ok (1834ms) | pass | `6f3593f3e8a4` |
| official-client-ui-connectors | `@deepseek-ai/dsh-client-ui-connectors@0.3.0-rc.2` | ok (1640ms) | ok (151ms, L1420) | ok (1962ms) | pass | `c8c29c904595` |
| official-experimental-terminal-bundle | `@deepseek-ai/dsh-experimental-terminal-bundle@0.3.0-rc.2` | ok (567ms) | ok (157ms, L1420) | ok (1923ms) | pass | `88ffb1e2dc12` |
| official-experimental-session-search | `@deepseek-ai/dsh-experimental-session-search@0.3.0-rc.2` | ok (1418ms) | ok (154ms, L1420) | ok (1820ms) | pass | `592e2b20044d` |
| official-experimental-session-titles-bundle | `@deepseek-ai/dsh-experimental-session-titles-bundle@0.3.0-rc.2` | ok (922ms) | ok (168ms, L1423) | ok (1955ms) | pass | `0d5a0dedd004` |
| official-experimental-forge-bundle | `@deepseek-ai/dsh-experimental-forge-bundle@0.3.0-rc.2` | ok (2326ms) | ok (248ms, L1420) | ok (2148ms) | pass | `c51bc7cc8f94` |
| official-experimental-tool-worktree | `@deepseek-ai/dsh-experimental-tool-worktree@0.3.0-rc.2` | ok (651ms) | ok (169ms, L1420) | ok (1981ms) | pass | `b46e20abfab0` |
| official-experimental-inspector-profile | `@deepseek-ai/dsh-experimental-inspector-profile@0.3.0-rc.2` | ok (1449ms) | ok (144ms, L1420) | ok (2237ms) | pass | `47fdb846d94a` |
| official-experimental-plugin-market-bundle | `@deepseek-ai/dsh-experimental-plugin-market-bundle@0.3.0-rc.2` | ok (2425ms) | ok (138ms, L1420) | ok (1948ms) | pass | `089c8b4898ef` |
| official-experimental-auto-review | `@deepseek-ai/dsh-experimental-auto-review@0.3.0-rc.2` | ok (479ms) | ok (134ms, L1420) | ok (1447ms) | pass | `a16595c8c93a` |
| official-experimental-badge-skill-bundle | `@deepseek-ai/dsh-experimental-badge-skill-bundle@0.3.0-rc.2` | ok (1046ms) | ok (138ms, L1420) | ok (1523ms) | pass | `bb76b92336f1` |
| official-experimental-voice-input-bundle | `@deepseek-ai/dsh-experimental-voice-input-bundle@0.3.0-rc.2` | ok (1124ms) | ok (138ms, L1420) | ok (1593ms) | pass | `5bf4f601a60c` |
| official-read-aloud-bundle | `@deepseek-ai/dsh-read-aloud-bundle@0.3.0-rc.2` | ok (1105ms) | ok (157ms, L1420) | ok (1637ms) | pass | `470e6530cadf` |
| official-experimental-ralph-bundle | `@deepseek-ai/dsh-experimental-ralph-bundle@0.3.0-rc.2` | ok (996ms) | ok (143ms, L1420) | ok (1728ms) | pass | `3797da40ef37` |
| official-experimental-liveshare | `@deepseek-ai/dsh-experimental-liveshare@0.3.0-rc.2` | ok (1126ms) | ok (147ms, L1420) | ok (2422ms) | pass | `e264e966e8ef` |
| official-experimental-cot-translation-bundle | `@deepseek-ai/dsh-experimental-cot-translation-bundle@0.3.0-rc.2` | ok (959ms) | ok (150ms, L1420) | ok (1590ms) | pass | `cc711b46ca87` |
| official-office-frame-forwarding-bundle | `@deepseek-ai/dsh-office-frame-forwarding-bundle@0.3.0-rc.2` | ok (993ms) | ok (134ms, L1421) | ok (1484ms) | pass | `6c2f758926a6` |
| official-cua-mcp | `@deepseek-ai/dsh-cua-mcp@0.3.0-rc.2` | failed (719ms) | skipped | skipped | fail | `ab1daa98e99e` |

### 5.2 社区 high-download 37 行（原 11 + 新增 26）

| 行 ID | 实际安装 `plugin@version` | install | dump（层行号） | boot（启动行耗时） | status | evidenceDigest 前 12 位 |
|---|---|---|---|---|---|---|
| community-mobile-plugin | `dsh-mobile-plugin@0.5.187` | ok (863ms) | ok (157ms, L1420) | ok (2748ms) | pass | `6bd5549924b4` |
| community-windows-mcp | `dsh-windows-mcp@0.2.23` | ok (669ms) | ok (180ms, L1420) | ok (3650ms) | pass | `997558dab309` |
| community-tokenbank | `dsh-tokenbank@0.3.21` | ok (695ms) | ok (183ms, L1420) | ok (2383ms) | pass | `80aad94b0be3` |
| community-cheso-design | `dsh-cheso-design@0.1.9` | ok (607ms) | ok (155ms, L1420) | ok (1722ms) | pass | `b80c87ef189b` |
| community-context | `dsh-context@0.95.1` | ok (621ms) | ok (159ms, L1420) | ok (2006ms) | pass | `c3c426514c64` |
| community-union-search | `dsh-union-search@0.41.58` | ok (970ms) | ok (180ms, L1420) | ok (2429ms) | pass | `c6790d05f4b1` |
| community-prime-memory | `dsh-prime-memory@0.32.2` | ok (1754ms) | ok (150ms, L1420) | ok (2204ms) | pass | `2ab513612d42` |
| community-perm-gate | `dsh-perm-gate@5.10.83` | ok (1740ms) | ok (172ms, L1455) | ok (1998ms) | pass | `e28b56df35d3` |
| community-manage-session | `dsh-manage-session@2.1.8` | ok (801ms) | ok (168ms, L1420) | ok (2128ms) | pass | `073a357a6504` |
| community-cost-meter | `dsh-cost-meter@1.9.115` | ok (703ms) | ok (166ms, L1420) | ok (2176ms) | pass | `9d903d456bd3` |
| community-remote | `dsh-remote@1.6.10` | ok (650ms) | ok (154ms, L1420) | ok (1966ms) | pass | `f174e07ca249` |
| community-dshmarket | `dshmarket@1.88.2` | ok (521ms) | ok (138ms, L1420) | ok (1787ms) | pass | `ba8b0149b5b3` |
| community-windows-parallel-mcp | `dsh-windows-parallel-mcp@0.34.0` | ok (655ms) | ok (134ms, L1420) | ok (1516ms) | pass | `de281f0a966c` |
| community-agent-compare | `dsh-agent-compare@4.0.0` | ok (1584ms) | ok (135ms, L1420) | ok (1519ms) | pass | `281667e08984` |
| community-plugin-catalog | `dsh-plugin-catalog@2026.1215.35449` | ok (2758ms) | ok (137ms, no layer) | skipped | pass-install-dump | `9cbe7636dac2` |
| community-mcp-connector | `dsh-mcp-connector@0.2.129` | ok (1214ms) | ok (139ms, L1420) | ok (2881ms) | pass | `5f28603268e6` |
| community-pet | `dsh-pet@0.4.14` | ok (3895ms) | ok (149ms, L1420) | ok (1519ms) | pass | `dce2e4304e0a` |
| community-mebular | `@mebular/dsh-plugin@0.3.9` | ok (1051ms) | ok (131ms, L1420) | ok (1774ms) | pass | `2f9ad29255a1` |
| community-connect-workbuddy | `dsh-connect-workbuddy@5.40.1` | ok (1286ms) | ok (141ms, L1420) | ok (1635ms) | pass | `2376c0737ffa` |
| community-preset-doctor | `dsh-preset-doctor@0.9.40` | ok (1265ms) | ok (142ms, L1420) | ok (1665ms) | pass | `8baefaa9320d` |
| community-free-search | `dsh-free-search@1.2.2` | ok (1228ms) | ok (141ms, L1420) | ok (1770ms) | pass | `920968f6b70a` |
| community-progress-union | `dsh-progress-union@0.26.47` | ok (1434ms) | ok (146ms, L1420) | ok (2432ms) | pass | `3e3beba7553d` |
| community-mnemon | `dsh-mnemon@0.5.68` | ok (1638ms) | ok (156ms, L1420) | ok (1796ms) | pass | `239a442af3b2` |
| community-archive-manager | `@michengai/dsh-archive-manager@1.8.3` | ok (1194ms) | ok (138ms, L1423) | ok (1475ms) | pass | `4ac7534e2433` |
| community-tidy-display | `dsh-tidy-display@0.9.101` | ok (2098ms) | ok (142ms, L1420) | ok (1434ms) | pass | `cad909a57107` |
| community-ds-bot | `ds-bot@0.4.12` | ok (2326ms) | ok (147ms, L1426) | ok (3692ms) | pass | `ff19ac449862` |
| community-xmanrui-im | `@xmanrui/dsh-im@5.14.1` | ok (1792ms) | ok (159ms, L1420) | ok (2568ms) | pass | `1d9760ef5f40` |
| community-spirit | `dsh-spirit@0.13.135` | ok (1430ms) | ok (153ms, L1420) | ok (2126ms) | pass | `466476833982` |
| community-skill-mcp-market | `dsh-skill-mcp-market@0.5.366` | ok (1243ms) | ok (136ms, L1420) | ok (1506ms) | pass | `7d1ff4d750c6` |
| community-harness-remote | `ds-harness-remote@0.6.11` | ok (1538ms) | ok (131ms, L1420) | ok (1614ms) | pass | `1560f9752820` |
| community-paste-dock | `dsh-paste-dock@0.2.27` | ok (1519ms) | ok (147ms, L1420) | ok (1717ms) | pass | `e367c8e84677` |
| community-skills-manager | `@michengai/dsh-skills-manager@1.5.14` | ok (1105ms) | ok (182ms, L1420) | ok (1961ms) | pass | `d11309f5fe82` |
| community-cite | `dsh-cite@0.15.0` | ok (1452ms) | ok (168ms, L1420) | ok (1771ms) | pass | `5bc02e4d8d1a` |
| community-whale-widget | `dsh-whale-widget@0.4.3` | ok (1284ms) | ok (180ms, L1420) | ok (1981ms) | pass | `ab845aaf7c17` |
| community-wallpaper-engine | `dsh-plugin-wallpaper-engine@1.5.4` | ok (2240ms) | ok (154ms, L1420) | ok (1850ms) | pass | `1cd404883ce9` |
| community-ops | `dsh-ops@0.5.8` | ok (517ms) | ok (152ms, L1420) | ok (1929ms) | pass | `710cbad7b5e6` |
| community-deep-view | `deep-view@0.1.2` | ok (949ms) | ok (134ms, L1420) | ok (1533ms) | pass | `e28ba94eb94f` |

### 5.3 社区厂商 connector 1 行（新增）

| 行 ID | 实际安装 `plugin@version` | install | dump（层行号） | boot（启动行耗时） | status | evidenceDigest 前 12 位 |
|---|---|---|---|---|---|---|
| community-qqbot | `@tencent-connect/dsh-qqbot@0.5.6` | ok (998ms) | ok (145ms, L1420) | ok (1897ms) | pass | `2bb028234c91` |

### 5.4 PerryLink/HCB roster 8 行（原 2 + 新增 6）

| 行 ID | 实际安装 `plugin@version` | install | dump（层行号） | boot（启动行耗时） | status | evidenceDigest 前 12 位 |
|---|---|---|---|---|---|---|
| perrylink-auto-review | `dsh-auto-review@0.15.6` | ok (653ms) | ok (176ms, L1420) | ok (1934ms) | pass | `60a4b61e6838` |
| perrylink-memento | `dsh-memento@0.5.35` | ok (704ms) | ok (158ms, L1420) | ok (2017ms) | pass | `9e693cb79523` |
| perrylink-hcb | `dsh-hcb@0.14.0` | ok (567ms) | ok (147ms, no layer) | skipped | pass-install-dump | `e9f6cf2c4a38` |
| perrylink-plugin-guide | `dsh-plugin-guide@0.5.12` | ok (1381ms) | ok (144ms, L1420) | ok (1648ms) | pass | `1f7e3f005e43` |
| perrylink-locator | `dsh-locator@0.22.3` | ok (788ms) | ok (141ms, L1420) | ok (2268ms) | pass | `0f8f298dd1a3` |
| perrylink-permission-rules | `dsh-permission-rules@0.8.17` | ok (1504ms) | ok (158ms, L1420) | ok (1804ms) | pass | `23d256dfe6cd` |
| perrylink-mcp-panel | `dsh-mcp-panel@0.6.46` | ok (544ms) | ok (147ms, L1420) | ok (1778ms) | pass | `7e23529c24f9` |
| perrylink-session-sync | `dsh-session-sync@0.3.18` | ok (1414ms) | ok (137ms, L1420) | ok (1596ms) | pass | `09fa9219e1c4` |

## 6. 失败行、非 boot 行与对照行（真实原因）

本次只有 5 行 `fail`（全部是 install 阶段失败），2 行 `pass-install-dump`（非 bundle），0 行 `partial`、0 次 boot 失败/超时。对照行 7 行中，2 个 release-age bare-name 行（`control-cheso-design-unpinned`、`control-manage-session-unpinned`）本次由 2026-12-14 的 fail 翻转为 pass（release-age 窗口移动，见 §7-2）；stale-tag 对照 `control-notion-unpinned` 仍为 pass；其余 4 个对照仍为 fail。

| 行 ID | 测试 spec | 解析/尝试版本 | status | 真实结果 |
|---|---|---|---|---|
| control-remote-unpinned | `dsh-remote` | 1.6.9 | fail | 裸名解析到 1.6.9（2026-12-14 为 1.6.8；latest 1.6.10）；1.6.9 的 `engines.dsh` 不含 0.3.0-rc.2，被 dsh 兼容检查拒绝，profile 已恢复。钉 1.6.10 的 core 行通过。 |
| control-tencent-meeting-build-gate | `@deepseek-ai/dsh-tencent-meeting@0.3.0-rc.2` | 0.3.0-rc.2 | fail | pnpm `ERR_PNPM_IGNORED_BUILDS`：`@tencentcloud/tmeet@1.1.3` 构建脚本未获批准；失败后 profile 残留该依赖且 bundles 未启用，已记 warning。 |
| control-notion-unpinned | `@deepseek-ai/dsh-notion` | 0.2.3-alpha.1 | pass | 裸名装到 npm `latest` 的旧版 0.2.3-alpha.1（无 DSH peers，所以兼容检查放行），install/dump/boot 都过，但**不是 0.3.0-rc.2 构建**。 |
| control-cheso-design-unpinned | `dsh-cheso-design` | 0.1.9 | pass | **与 2026-12-14 不同**：本次裸名解析到 latest 0.1.9（旧版 0.1.6 已过 release-age 窗口），install/dump/boot 通过。说明 bare-name 结果会随时间翻转。 |
| control-union-search-unpinned | `dsh-union-search` | 0.41.4 | fail | 裸名解析到 0.41.4（latest 0.41.58）；`engines.dsh` 为 `>=0.4.0-alpha.1 <0.5.0-0` 被拒；钉 0.41.58 通过。 |
| control-manage-session-unpinned | `dsh-manage-session` | 2.1.8 | pass | **与 2026-12-14 不同**：本次裸名解析到 latest 2.1.8（旧版 2.1.4 已过 release-age 窗口），通过；2026-12-14 同名 spec 曾解析到 2.1.4 被拒。 |
| control-cost-meter-unpinned | `dsh-cost-meter` | 1.9.113 | fail | 裸名解析到 1.9.113（2026-12-14 为 1.9.112；latest 1.9.117，钉住 core 为 1.9.115）；`engines.dsh` 拒绝 0.3.0-rc.2。 |
| official-cua-mcp | `@deepseek-ai/dsh-cua-mcp@0.3.0-rc.2` | 0.3.0-rc.2 | fail | pnpm `ERR_PNPM_IGNORED_BUILDS`：`@deepseek-ai/dsh-subprocess-local@0.3.0-rc.2`、`koffi@3.1.1`、`node-pty@1.2.0-beta.15` 构建脚本未获批准；失败后 profile 残留，已记 warning。 |
| community-plugin-catalog | `dsh-plugin-catalog@2026.1215.35449` | 2026.1215.35449 | pass-install-dump | install/dump ok；包未声明 `dsh.bundle`（无 layer、未启用为 bundle），boot 按设计跳过。 |
| perrylink-hcb | `dsh-hcb@0.14.0` | 0.14.0 | pass-install-dump | install/dump ok；`dsh-hcb` 是 HCB 数据/门禁子项目包（带 `hcb` CLI bin，未声明 `dsh.bundle`），不是 profile bundle；boot 按设计跳过。 |

> 上述解析/尝试版本均来自最终运行产物（`matrix.json` 的 `resolved.version` / `install.attemptedVersion`），不是手填。  
> 所有对照行结果仅代表 **2026-12-15 本次运行**；裸名安装依赖 pnpm release-age 窗口与 npm 发布状态，隔天可能变化。

## 7. 关键发现

1. **官方 bundle 的 npm `latest` dist-tag 普遍陈旧（范围扩大到全部官方行）**：本次纳入的 30 个官方 core bundle 中，**30/30** 的 `latest` 都不是 `0.3.0-rc.2`；新增 24 个全部如此（2026-12-14 发布 0.3.0-rc.2 构建，但 latest 仍指向旧 alpha/rc：`0.0.1-rc.1`、`0.1.6-alpha.1`、`0.1.7-alpha.1`、`0.2.1-alpha.1`、`0.2.1-alpha.2`、`0.2.1-alpha.4`、`0.2.2-alpha.2`、`0.2.3-alpha.1`、`0.2.3-alpha.3`、`0.2.3-alpha.4`、`0.3.0-alpha.1`）。裸名安装会静默拿到旧构建；原对照行 `control-notion-unpinned` 也验证了旧版可 boot 但不是 0.3.0-rc.2。**建议 HCB 必须记录 `resolvedVersion` 与钉住 spec，并建议官方修 dist-tag。**
2. **裸名/ release-age 结果会随时间漂移，隔天可翻转**：2026-12-14 运行中 5 个 bare-name 对照因 release-age 解析旧版被 `engines.dsh` 拒绝；2026-12-15 本次运行中，`control-cheso-design-unpinned`（0.1.6→0.1.9）与 `control-manage-session-unpinned`（2.1.4→2.1.8）因旧版过了 release-age 窗口而**翻转为 pass**；同时 `dsh-remote`（1.6.8→1.6.9）与 `dsh-cost-meter`（1.9.112→1.9.113）解析到的旧版也变了。**同一 spec 的 pass/fail 可在不改变插件的情况下变化**——这是本次扩展最有价值的边界证据。HCB 必须带时间戳与 resolved version，不能把裸名结果当作稳定事实。
3. **构建脚本审批门仍是主要真实摩擦点**：本次 5 个 fail 中有 2 个是 pnpm `ERR_PNPM_IGNORED_BUILDS`（已覆盖原 tencent-meeting 对照 + 新官方 `cua-mcp`，后者被拦 3 个包：`dsh-subprocess-local`、`koffi`、`node-pty`）；官方 feishu 在显式批准 `@larksuite/cli` 后通过。失败行会留下 profile 残留（2 行已记 warning）。HCB 应记录 `allowBuilds` / `blockedBuildScripts` / 残留状态，而不是自动批准。
4. **“能安装”不等于“运行时 bundle”**：2 个高下载/本体包（`dsh-plugin-catalog`、`dsh-hcb`）未声明 `dsh.bundle`，`dsh plugin add` 仍成功（作为普通依赖写入 profile），但 `--dump-config` 无 layer、不会挂载，boot 按设计跳过。HCB 需要区分 `installable dependency` 与 `runtime-tested bundle`；这两行不应被当成 boot-tested。
5. **registry/mirror 版本同步存在空档**：本次全局配置 registry 为 `https://registry.npmmirror.com`，但 `@deepseek-ai/dsh-linear@0.3.0-rc.2` 在 npmmirror 返回 404（npmjs 上存在），因此该行用 `installArgs: ["--registry=https://registry.npmjs.org"]` 安装并通过；其余行走 npmmirror。建议 HCB 记录实际 registry 与 fallback，避免把镜像延迟误判为插件不可安装。
6. **boot 是高价值断言，且全部装成功的 bundle 都通过**：78 行 install 成功，其中 76 行 boot ok，0 行 bootFailed/timeout、0 行 partial；boot 启动行中位 1850ms。`--dump-config` 只做 YAML 组合、不导入插件模块；本次所有 pass 行才证明模块可解析、Loader tree 可完整挂载。建议 HCB tested 层至少包含 boot（或等价 Loader mount）。
7. **warnings 不能丢**：71/83 行带警告（共 82 条）；66 行安装输出含 pnpm peer-dependency 警告；7 行出现 `Agent skills awaiting approval`（`official-feishu`、`official-wecom`、`community-mobile-plugin`、`control-tencent-meeting-build-gate`、`official-dingtalk`、`community-windows-parallel-mcp`、`community-tidy-display`）；2 个失败安装留下 profile/plugin 残留；另有 deprecated subdependency 警告。若只看 exit code/层存在会漏掉这些信号。
8. **实验性/可选官方 bundle 的挂载表现**：新增的 16 个 experimental bundle 全部 pass；新增的 5 个 optional bundle 中 4 个 pass、1 个（cua-mcp）因 build 门失败；说明 0.3.0-rc.2 的模块解析/Loader 挂载对这批官方版本整体健康，但安装期 build 审批仍是独立门槛。
9. **描述与兼容声明可能不一致**：例如 `dsh-tidy-display` 的包描述仍写“Harness 0.1.0-0.2.1”，但 manifest 的 `engines.dsh` 允许 0.3.0-rc.2 且实测 install/dump/boot 通过。判断兼容性应以 manifest 的 `engines.dsh` / DSH peers 与实测为准，而不是描述文案。
10. **启动层行号并不固定**：不同 bundle 追加的层数不同，层头行号出现 L1420/L1421/L1423/L1426/L1455；比较“层是否出现”应匹配 `# == <package>`，不要写死行号。

## 8. 局限（不要把这些行当成超出其含义的保证）

- **单机单 OS 单时间**：仅 WSL2 Linux x64、Node v24.22.3、pnpm 12.21.0、registry npmmirror（linear 用 npmjs fallback）；没有 Windows/macOS/其他发行版，不是 50×3 矩阵；所有结果仅代表 2026-12-15 18:18–18:26 这次运行。
- **boot 不等于功能**：只验证 install + 层组合 + 模块解析 + Loader tree 完整挂载；不调用模型、不登录账号、不连接真实飞书/Notion/腾讯文档/钉钉/Linear/QQ 等 SaaS、不点击 UI、不执行工具。connector 的真实集成、需要凭据的行为、模型相关路径全部未测。
- **模板单一**：只测 `web` profile 模板；`headless` / `acp` / `sdk` 等未测。若干插件只证明挂载（例如 Windows 自动化、桌面/Office/语音/computer-use 类插件在 Linux 上的功能未测）。
- **非 bundle 行**：`dsh-plugin-catalog` 与 `dsh-hcb` 仅完成 install+dump，无 layer、未 boot；不能当作 Loader 挂载通过。
- **选择偏差**：不是随机抽样或全量普查：官方 24 = 剩余全部官方 bundle；社区 26 = 2026-12-15 周下载 top 26（+1 腾讯 QQ connector）；PerryLink 6 = 与 HCB/标准/质量相关的资产。npm search 报 20,568 hits；仅看了前 1,000（按相关度）并按周下载排序；周下载是快照不是用户数，官方包的下载量还受内部依赖安装放大影响。仍有大量中长尾插件未测。
- **时间/网络相关**：裸名对照行的解析结果随 npm 发布和 pnpm release-age 窗口变化（本次已观测到翻转）；core 行全部钉版本，因此 core 结果更稳定，但仍依赖 npm 上对应版本与依赖存在。安装耗时是 **warm pnpm store**（`/home/yy/.local/share/pnpm/store`）下的值，冷缓存会更慢；bootstrap 32.6s 也受网络影响（上次 47.9s、本次 32.6s）。
- **构建脚本**：只为 feishu 显式批准了 `@larksuite/cli`；未审查其脚本内容；`cua-mcp` 与 tencent-meeting 默认被拦并如实记录；其他需要 build 的插件可能同样需要审批。bootstrap 的 npm 日志也提示运行时依赖有 4 个包带 install scripts 未覆盖 allowScripts（`@deepseek-ai/dsh-subprocess-local`、`koffi`、`node-pty`、`protobufjs`），本次未逐一审查。
- **宿主 dsh 环境限制**：本机全局 `dsh` 在 WSL 下不能 boot（缺 Linux 原生 addon），本次 boot 用同版本 Linux-native npm 临时副本；`matrix.json` 的 `runtime.source=bootstrap-npm` 如实记录。`--bootstrap-runtime` 需要网络访问 npm registry。
- **`~/.dsh` 说明**：runner 所有 dsh 调用都显式设置临时 `DSH_HOME`（`--version` 探测也先设临时 home）；证据里没有真实 `~/.dsh` 路径。本机真实 `~/.dsh` 属于正在运行的宿主 GUI，宿主自身在会话期间可能写入它，和本 runner 无关。
- **证据可分享性**：证据含本地临时路径、插件 `package.json`（描述/依赖等）与安装日志；启动 token 已脱敏。对外分享前仍建议浏览一遍（日志可能含插件输出）。
- **未覆盖**：CVE/安全审计、supply chain、许可证、签名、真实功能基准、性能基准；Windows 自动化 / CUA / 桌面预览 / 语音等平台相关功能未测。

## 9. 文件清单与校验

| 文件 | 说明 |
|---|---|
| `run.mjs` | 可复跑 runner：临时 DSH_HOME / 安装 / dump / boot / 证据 / matrix 输出；支持 `--dry-run`、`--only`、`--no-boot`、`--bootstrap-runtime`、`--runtime-bin`、`--checkpoint`、`--install-timeout-ms` 等；含 `installArgs` 与多行 `blockedBuildScripts` 解析 |
| `plugins.json` | 输入插件列表（83 条 = 76 core + 7 control），含选择口径、allowBuilds、installArgs、2026-12-14/15 观测数据；`sha256 = d39e94becf8caf2047fb366815750a05055ea94f876a660820439e2582d0f75a`（61962 bytes） |
| `plugins.0.3.0-rc.3.json` | 0.3.0-rc.3 复跑输入（同一 83 行；30 个官方 core + tencent-meeting 控制行改钉 `@0.3.0-rc.3`；其余版本保持不变；`sha256 = b51375007007b3c646823d7221008d420fdcd7371ef123f502d8daef7940a4b7`，61951 bytes） |
| `matrix.json` | 83 行结果 + 环境 + 方法 + 每行耗时/错误/证据哈希；`sha256 = 4d514ba8905c921a8b8426476c7921f039e40457b1de29085bfed9ed71c29711`（431224 bytes） |
| `evidence/` | 567 个证据文件（83 个行目录内 566 个文件 + `runtime-install.log`），4,849,872 bytes（约 4.63 MiB）；每行 `install.log` / `dump-config.yml` / `boot.log` / manifests / `row.json` |
| `runs/0.3.0-rc.3/` | 0.3.0-rc.3 完整输出：`matrix.json`、`plugins.json`、564 个证据文件（4,823,233 bytes）与可复算哈希；`node verify.mjs --matrix runs/0.3.0-rc.3/matrix.json` 通过（647 hashes） |
| `run.test.mjs` | 16 项测试（纯函数 + dry-run CLI + rc.2/rc.3 输入清单），`node --test run.test.mjs` 全过 |
| `verify.mjs` | 复算 `matrix.json` 中 567 个证据文件 / 650 个哈希、summary 与行一致性；本次输出：`verify.mjs: OK — 83 rows, 567 evidence files / 650 hashes verified; 76 core rows (73 pass, 3 non-pass), 7 controls; statuses pass=76 partial=0 fail=5; matrix hcb-runtime-matrix/0.3.0-mvp/1` |
| `package.json` | 便捷 scripts：`npm test` / `npm run dry-run` / `npm run matrix` / `npm run verify` |
| `README.md` | 本文件 |

完整哈希位于 `matrix.json`；每个 `evidence/<id>/row.json` 是该行自包含快照（不含 `rowJson` 字段；其哈希记录在 `row.evidence.rowJson`）。  
复算：`node verify.mjs`（只读；任何文件被改动或缺失都会非零退出）。

## 10. 下一步（给 HCB / 0.3.0 数据落地）

> 2026-12-17 更新：第 1 项已落地（HCB `data/runtime/0.3.0-rc.2/`、`data/runtime/0.3.0-rc.3/`，带 provenance 与逐文件哈希）；HCB 侧声明矩阵未重审，`data/runtime/index.json` 明确记录两层覆盖边界。

1. 把这 **83 行**作为 HCB「0.3.0-rc.2 tested」种子写入矩阵/feed（原 0.3.0 为 0 行）：官方 30 + 社区 38 + PerryLink 8 = 76 core，另保留 7 对照行；保留 evidence SHA-256 与 boot 断言；非 bundle 行标注 `bootSkippedReason="not a bundle"`。
2. 在 HCB 字段中显式增加：`resolvedVersion`、`pinnedSpec`、`registry`、`releaseAgeResolvedOldVersion`（对照行证据）、`buildScriptsApproved`、`blockedBuildScripts`、`warnings`、`bootTemplate`、`runTimestamp`、`installedAsDependencyOnly`。
3. 扩到 100+ 插件、更多宿主（Linux/Windows/macOS）与更多模板（headless/sdk）；补真实功能 smoke 与可复算 badge；把本次的 checkpoint 模式用于长跑。
4. 在 HCB 报告里建议生态侧修：官方 bundle 的 npm `latest` dist-tag（本次 30/30 官方 core 均陈旧）；registry 镜像同步（`dsh-linear@0.3.0-rc.2` 在 npmmirror 404）；把 build 审批要求（含 cua-mcp 的 3 个依赖）写进插件文档；让 bare-name 安装结果带 resolved version 与时间戳，避免把 release-age 旧版误判为插件不支持 0.3.0。
