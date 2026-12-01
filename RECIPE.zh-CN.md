# Herdr SFTP

面向 Herdr Desktop 的 `hc` 感知单栏 SFTP/SCP 模组。它以增量方式与 `Files`、`Changes` 并列放在右侧面板中，直接复用 `hc machine ls --json` 的远端主机信息，提供上传下载、权限控制与远端文件管理，不修改 Herdr 内置模组。

![Herdr SFTP](preview.png)

本文件是供 `herdr.dev/mods` 与编程 Agent 使用的设计与验收规格书；同目录 `mods/sftp/` 是完整实现。

## 界面组成

- **面板切换栏（`view: "switcher"`，高 34px）**：位于 `panel-body` 上方，提供 `Files | Changes | SFTP` 切换标签（存在进行中传输时在 `SFTP` 上显示旋转状态图标）和右侧关闭按钮。
- **SFTP 主面板（`panel-body` 下的 `sftp` 子块）**：
  - **40px 顶栏**：`SFTP` 标题、主机选择器（点击展开内联主机列表，展示在线状态或 `via` 标记），以及上传文件、新建文件、新建文件夹、刷新 4 个按钮。
  - **30px 路径栏**：上级目录（根目录或未解析 `~` 时禁用）、主目录（`~`）、同步终端 `cwd`（远端空间可见）、可点击路径跳转（支持 `~`、`~/...`、相对路径与绝对路径）、显示/隐藏点文件开关。
  - **过滤栏**：实时过滤当前目录文件名，非空时显示一键清除 `×` 按钮。
  - **内联操作栏与错误条**：新建文件/文件夹（支持 `umask` 与八进制权限芯片 `600`/`644`/`755`/`700`/`775`）、重命名、权限修改（目录支持递归 `-R`）、路径跳转与删除二次确认；错误条可单独关闭。
  - **文件列表**：28px 行高、目录优先排序，自动复用 Better Icons（未安装时回退内置线性 SVG），展示符号链接 `↗`、文件大小、八进制权限与一键下载按钮；空目录与非空目录底部均保留拖拽提示与 `Upload folder…` 入口。
  - **右键菜单与传输队列**：文件/文件夹右键提供下载、上传至此目录、重命名、权限、复制远端路径与删除（`--via` 主机自动隐藏传输项）；底部传输栏优先显示进行中与排队任务。

## 行为约定

- **跟随远端空间与终端目录**：仅读取属于当前空间 `tabs` 的终端 `cwd`，避免跨空间串目录；手动切主机或目录后暂停自动跟随，直到切换空间或点击同步按钮。
- **不可见时零轮询**：窗口隐藏、右侧面板隐藏或当前停在 `Files`/`Changes` 时，暂停 350ms 同步与 10s 主机轮询，不产生后台 SSH 请求。
- **跨机安全隔离**：条目、内联弹窗、系统文件选择器和拖拽事件均在发起时锁定来源主机与目录，切换空间/主机自动关闭未确认弹窗。
- **不覆盖串行传输**：上传下载自动编号去重（`name (1).ext`）并串行执行；Windows 下载自动清洗非法字符与保留设备名；OpenSSH 9+ 下载源路径使用字符类 `[[]` / `[*]` / `[?]` 转义通配符而不引入反斜杠；IPv6 主机自动加 `[...]`。

## 组成与接入

- 源码位于 `mods/sftp/`（`main.js`、`transfer.js`、`ui.js`、`mod.json`、`mod.schema.json`、`icons/*.svg`）。
- 在个人布局（不要修改内置 `main` 布局）的 `panel` 列设置 `"gap": 6`，在 `panel-body` 上方加入 34px `panel-tabs`（`mod: "sftp", props: { view: "switcher" }`），在 `panel-body.children` 中加入 `{ "id": "sftp", "type": "block", "content": { "mod": "sftp" } }`。
- 外部命令透明清单：`hc machine ls --json`、通过 `hc exec` 在远端执行 POSIX `sh`（列举/创建/改权限/重命名/删除）、本机 `scp -r`（`BatchMode=yes`）以及本机 `powershell`/`sh` 去重目标路径；不发送任何遥测。

## 注意事项与验收标准

- 复制 `mods/sftp/` 到 `~/.config/herdr-app/mods/sftp/`，**不要使用符号链接**（Herdr 不跨软链加载 SVG），也不要复制自动生成的 `gpui-kit.d.ts` / `jsconfig.json`。
- 更新已有安装时保留 `mod.json` 中的 `settings` 字段。
- 验收：`herdr-app check ~/.config/herdr-app/mods/sftp` 通过、`herdr-app status` 返回 `"errors": []`、面板切换与上传下载/权限/重命名/删除均正常工作。
