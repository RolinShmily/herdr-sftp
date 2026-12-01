# herdr-sftp

[English](README.md) | **[简体中文](README.zh-CN.md)**

[![CI](https://github.com/RolinShmily/herdr-sftp/actions/workflows/test.yml/badge.svg)](https://github.com/RolinShmily/herdr-sftp/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

面向 **[Herdr Desktop](https://herdr.dev)** 的 `hc` 感知右侧 SFTP/SCP 模组，与 `Files`、`Changes` 并列扩展，不覆盖或修改原有文件面板。

![Herdr SFTP](preview.png)

## 这是什么

- **零配置复用 `hc` 主机**：直接读取 `hc machine ls --json`，自动跟随当前远端空间的主机与终端实时 `cwd`，也支持手动切换主机和一键同步终端目录。
- **不覆盖的安全传输**：支持顶部按钮上传、上传文件夹、右键目标目录上传，以及直接拖拽本地文件/文件夹到列表或子目录行上传；下载支持一键到 `Downloads` 或自选目录。同名自动编号去重（`name (1).ext`），串行队列执行避免并发冲突。
- **远端文件与权限管理**：支持新建文件/文件夹时按远端 `umask` 或显式八进制权限（`600`/`644`/`755` 等预设）创建，支持右键 `Permissions…`（含目录递归 `-R`）、重命名、二次确认删除、点击路径栏跳转（支持 `~`、`~/...` 与相对路径）、实时过滤与隐藏文件开关。
- **跨平台 OpenSSH 细节处理**：自动用字符类转义 OpenSSH 9+ SFTP 模式的 glob 通配符（`[` `*` `?`）且不引入反斜杠，自动包裹 IPv6 主机地址，Windows 下载自动清洗非法文件名，Windows 上传默认省略 `scp -p` 以沿用远端 `umask`。
- **增量式面板集成**：在右侧面板顶部提供紧凑的 `Files | Changes | SFTP` 切换栏，面板隐藏时自动暂停后台 SSH 轮询，在命令面板注册 `Toggle SFTP panel`，提供兼容 Better Config 的 `mod.schema.json`，安装 [Better Icons](https://github.com/munza/herdr-mods/tree/main/better-icons) 后自动复用其文件类型图标。

## 环境要求

- **Herdr Desktop**（`herdr-app` ≥ 0.1.18）与 **`herdr-core`（`hc`）**，并已配置至少一台 SSH 远端主机（`--via` 自定义通道主机支持浏览、重命名、改权限、删除，禁用 `scp` 传输）。
- 本机 `PATH` 可用 **OpenSSH**（`scp` 支持密钥免密 `BatchMode=yes`，已在 OpenSSH 9+ 实测）。
- 远端主机具备 **POSIX `sh`**（有 `python3` 时走单次快速列举，否则自动回退到 `sh` + `stat`）。
- 仅在运行本仓库单元测试时需要 **Node.js 20+**。

## 怎么使用

### 交给 Herdr Agent 安装（推荐）

在 Herdr Desktop 中直接向 Agent 发送：

```text
Read ~/.config/herdr-app/AGENTS.md, then add this mod: https://github.com/RolinShmily/herdr-sftp/tree/main
```

待 `herdr.dev/mods` 社区索引收录后，也可直接使用 `herdr.dev/mods/RolinShmily/herdr-sftp`。模组规格与布局接线说明见 [RECIPE.zh-CN.md](RECIPE.zh-CN.md)（[English](RECIPE.md)）。

### 手动安装与更新

1. 将 `mods/sftp/` **复制**到 `~/.config/herdr-app/mods/sftp/`（不要用符号链接，Herdr 不会跨软链加载 SVG 图标）。更新覆盖时保留原 `mod.json` 中的 `settings` 字段。
2. 在个人布局（如 `~/.config/herdr-app/layouts/custom.json`）的 `panel` 列设置 `"gap": 6`，在 `panel-body` 上方加入 34px `panel-tabs`（`mod: "sftp", props: { view: "switcher" }`），并在 `panel-body.children` 中加入 `{ "id": "sftp", "type": "block", "content": { "mod": "sftp" } }`。
3. 校验并生效：

```sh
herdr-app check ~/.config/herdr-app/mods/sftp
herdr-app status
```

### 可选配置（`mod.json`）

可在 `~/.config/herdr-app/mods/sftp/mod.json` 中按需加入 `settings` 字段（Schema 见 [`mods/sftp/mod.schema.json`](mods/sftp/mod.schema.json)）：

```json
{
  "settings": {
    "preserveMode": "auto",
    "defaultFileMode": "",
    "defaultDirMode": ""
  }
}
```

## 运行的外部命令

- `hc machine ls --json`：读取已配置的远端主机与 SSH 目标（仅在 SFTP 面板可见时轮询）。
- 通过 `hc exec` 在远端执行 `sh -c`：列举目录（优先 `python3`，无则回退 POSIX `sh` + `stat -L`）、挑选不冲突的远端上传路径，以及按用户操作执行 `mkdir`、`: >`、`chmod`、`mv`、`rm -rf`。
- 本机执行 `scp -r [-p] -o BatchMode=yes -o ConnectTimeout=15 -- <src> <dst>`：按用户操作执行上传与下载。
- 本机执行 `powershell -NoProfile -Command ...`（Windows）或 `sh -c ...`（Linux/macOS）：创建下载目录并挑选不冲突的本地保存路径。
- 只读 `readTextFile` 读取本模组 `mod.json` 及可选的 `better-icons/icons.json`。

本模组不发送任何遥测数据，也不会修改 Herdr 内置布局或内置模组。

## 文档

| 文档 | 说明 |
| :--- | :--- |
| [RECIPE.zh-CN.md](RECIPE.zh-CN.md) / [English](RECIPE.md) | Herdr 社区模组规格书：界面、行为、接线方式与验收清单 |
| [docs/architecture.md](docs/architecture.md) | 组件架构、多角色视图模型、数据流与目录结构 |
| [docs/design.md](docs/design.md) | 设计取舍、权限策略、OpenSSH 兼容与非目标 |
| [docs/development.md](docs/development.md) | 本地同步调试、测试命令、CI 与扩展说明 |
| [docs/reference.md](docs/reference.md) | `mod.json` 配置项、视图角色、共享状态键与远端脚本协议 |

## 致谢

- 22 个线性 SVG 图标遵循 [Lucide Icons](https://github.com/lucide-icons/lucide) 风格约定（ISC，详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)）。
- 运行时可选适配 `munza/herdr-mods` 的 [Better Icons](https://github.com/munza/herdr-mods/tree/main/better-icons)，`mod.schema.json` 遵循 Better Config 约定。

## 许可证

[MIT](LICENSE) — Copyright (c) 2026 RoL1n_SrP
