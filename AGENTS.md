# 维护钩子

| 触发 | 同步动作 |
| --- | --- |
| 功能新增 / 行为变更 | 更新 `README.md` / `README.zh-CN.md` 三模块（及「What it runs」外部命令清单）；同步 `RECIPE.md` / `RECIPE.zh-CN.md`、`docs/architecture.md` 或 `docs/design.md`；补充 `tests/transfer.test.mjs` 对应样例 |
| `mod.json` settings、shared key、视图角色或布局接入方式变更 | 同步 `mods/sftp/mod.schema.json`、`RECIPE.md` / `RECIPE.zh-CN.md` 与 `docs/reference.md` |
| `mods/sftp/icons/` 增删图标 | 确认 `tests/transfer.test.mjs` 图标一致性测试通过；若引入新第三方素材同步更新 `THIRD_PARTY_NOTICES.md` |
| 测试路径、脚本或 GitHub workflow 变更 | 更新 `.github/workflows/test.yml`、`docs/development.md` 与 `CONTRIBUTING.md` |
| 顶层目录或 `mods/sftp/` 资产位置变更 | 更新 `docs/architecture.md`「Repository layout」、`RECIPE.md` 与本文件 |

## 备注

- 采用 rolling `main`，不设 `CHANGELOG.md` / `release.yml` / 版本 tag；commit history 即变更记录（见 `docs/design.md`）。
- 不提交 Herdr 自动生成的 `gpui-kit.d.ts`、`herdr.d.ts`、`jsconfig.json`。
