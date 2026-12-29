# AGENTS.md

本文件为本仓库（`AndreHu88/AndreHu88.github.io`，站点 `https://www.sohod.cn`）的工程协作与 AI Agent 开发规范。所有修改均应遵守以下架构约定与质量门禁。

## 1. 项目概览与技术栈

- **定位**：基于 Jekyll 的个人站点，包含写作归档（`_posts/`）、知识库（`_library/`）、56 个纯前端实用工具（`tools/`），以及多组自动化数据看板/雷达（早报、市场看板、70 城房价、36 城人口、31 省人口与新生儿、工具动态、掘金、AI 模型图谱/订阅/成本/黑话、Skill 广场）。
- **固定版本（与 CI 对齐）**：
  - Ruby `3.3.12` / Bundler `2.6.3` / Jekyll `4.4.1`（见 `Gemfile` 与 `.github/workflows/pages.yml`）
  - Node.js `24`（**无 `package.json`、零 npm 第三方依赖**；同步脚本使用原生 ESM `.mjs`，测试使用内置 `node:test` 与 `node:assert/strict`）

## 2. 常用命令

```bash
# 本地实时预览（输出至 $TMPDIR/blog-jekyll-site，不污染仓库）
./serve.sh

# 生产构建检查
JEKYLL_ENV=production bundle exec jekyll build --trace

# 运行全站自动化测试（提交前必跑）
node --test tests/*.test.js

# 单个数据同步脚本调试（支持 --offline / --force）
node scripts/sync-province-population.mjs --offline
node scripts/sync-province-population.mjs --force
```

## 3. 目录地图

- `_config.yml`：站点全局配置、`navigation` 顶部常驻（`pin`）与分组目录、`exclude` 构建排除项。
- `_data/`：站点静态数据；历史手维护基线通常为 `*_raw.json` / `*.yml`，自动化生成的生产快照为 `*.json`。
- `scripts/sync-*.mjs`：数据抓取、清洗与快照生成脚本，导出纯函数供单元测试直接 `import`。
- `.github/workflows/`：`pages.yml` 负责测试与 Pages 部署；各 `sync-*.yml` 定时执行同步、跑测试、有变更时自动提交并触发 `pages.yml`。
- `assets/js/`：前端交互脚本（UMD / IIFE 风格，同时支持浏览器挂载与 Node `require()` 单元测试）。
- `_sass/` & `style.scss`：SCSS 样式分片，由根目录 `style.scss` 通过 `@use` 统一汇总。
- `_layouts/` & `_includes/`：Jekyll 布局与复用片段（头部 `site-header.html`、`cockpit-bar.html`、页脚 `footer.html`、首页早报等）。
- `tests/`：全站契约测试（`site-contracts.test.js`、`navigation.js`）与各专题单测。

## 4. 新增数据雷达 / 专题页标准清单

新增一个数据看板或交互专题页时，按以下清单一次性补齐接线：

1. **数据与同步脚本**
   - 在 `_data/` 放置基线与生成快照；在 `scripts/sync-<name>.mjs` 实现同步逻辑并导出核心解析/构建函数。
   - 脚本必须支持 `--offline` 与 `--force`；无实质数据变化时跳过写盘（忽略 `updated_at` 对比）；离线或网络偶发失败时**必须保留历史快照中已核验字段**（如 `source_url` / `source_title`），不可覆盖为 `null`。
2. **页面与安全内联数据**
   - 页面使用 `layout: default` 与明确 `permalink`；Liquid 内联 JSON 必须做防闭合/注入转义：
     ```liquid
     <script id="<name>-data" type="application/json">{{ site.data.<key> | jsonify | replace: '</', '<\/' | replace: '<!--', '\u003c!--' }}</script>
     ```
3. **前端模块与视觉规范**
   - 采用 UMD 模式编写 `assets/js/<name>.js`，将统计计算、筛选排序、速报格式化、SVG 生成抽为纯函数导出。
   - 所有动态拼接 HTML 必须经 `escapeHtml`，外链经 `safeUrl`（仅放行 `https?://`）。
   - 表格排序时 `null` / `NaN` 必须统一沉底，不得当成 `0` 参与排序。
   - 优先复用既有 `hs-*` / `cp-*` 终端组件与纯内联 SVG 图表，不引入重型第三方图表库；样式须同时兼容浅色与 `[data-theme="dark"]` 深色主题。
4. **全站接线**
   - `_sass/_<name>.scss` 并在 `style.scss` 中 `@use`（若复用已有分片则按需增量补充）。
   - `_config.yml`：`navigation` 中添加条目（`pin` 为唯一正整数，常驻顶栏位有限，非高频主入口不占用 `pin`）。
   - `index.html`（按需加入首页工作台入口）、`_includes/footer.html`、`search.json`（注意逗号衔接，保持合法 JSON）。
   - `.github/workflows/sync-<name>.yml`：定时调度 + `workflow_dispatch`，提交前必须跑 `node --test tests/*.test.js`。
5. **自动化测试**
   - 新增 `tests/<name>.test.js`，覆盖数据完整性、同步脚本解析与离线幂等、前端纯函数、SVG 输出及路由/导航/页脚/搜索接线。

## 5. 硬性约束与避坑指南

- **禁止内部脚注**：不要在数据看板页面添加内部同步说明或静态构建脚注（`hs-source-note` 等已被单测显式禁止）。
- **守护全站契约**：修改 `_config.yml` 导航、首页工作台、页脚或 56 个工具元数据时，务必核对 `tests/site-contracts.test.js`，避免破坏既有契约。
- **不提交构建产物**：`_site/`、`.jekyll-cache/`、`.sass-cache/` 等已列入 `.gitignore`，临时脚本与中间文件不要提交进仓库。
- **排除非发布根目录文件**：在根目录新增仅供开发/协作的文档或脚本时，必须同步加入 `_config.yml` 的 `exclude:` 列表，防止被 Jekyll 公开构建到线上站点。

## 6. Git 提交与交付规范

- 默认主分支为 `master`，提交信息遵循 Conventional Commits（如 `feat(population): ...`、`fix(...): ...`、`chore(...): ...`）。
- 提交前必须执行 `node --test tests/*.test.js` 且全部通过。
- 因 `master` 分支每日存在 GitHub Actions 自动同步数据的 bot 提交，推送前务必先执行 `git pull --rebase origin master`，确认无冲突且测试通过后再 `git push origin master`。
