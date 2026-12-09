# 简报编辑台

编辑部撰写内部简报，核对刊号与稿件标识后保存可重新打开。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── src/views/WorkbenchView.vue|tsx  全部模块共享工作台
│   ├── src/domain/           每个模块独立数据计算与状态逻辑
│   ├── src/api/local-service.ts   本地数据服务：列表、筛选、动作流转、导出
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   ├── src/release/          发布登记本、版本严格诊断、浏览器报错采集（纯逻辑可单测）
│   ├── src/bulletin/         现场简报白名单净化渲染（保留文字与加粗格式）
│   ├── scripts/              值班发布 CLI 与双包拆分、sourcemap 定位适配
│   └── vite.config.ts        dev server 配置（open: false，无 /api 代理）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5173/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

普通 `vite build` 只产出无 sourcemap 的 `dist/`。值班发布请走下面的双包流程。

## 值班发布：公开发布包 + 内部诊断包

每次发布产出两个**独立交付包**，落在 `frontend/releases/<版本>+<构建标识>/`：

| 交付包 | 目录 | sourcemap | 谁能用 |
| --- | --- | --- | --- |
| 公开发布包 | `public/` | 0 个，JS 中也无 `sourceMappingURL` 引用 | 所有人，两个入口 `index.html`（运营概览）与 `desk.html`（简报编辑台）均可打开 |
| 内部诊断包 | `internal/` | 同次构建的全部 sourcemap（hidden） | 有访问权限的值班人员，用于核对同次发布的浏览器报错位置 |

构建期会把发布版本号与构建标识注入产物（页面导航处显示「发布版本 x.y.z」），
浏览器报错报告因此自带发布版本。报告先落浏览器 `localStorage` 队列再投递，
发布或网络中断后刷新不丢，恢复后可重放。

```bash
cd frontend
npm run release -- 2026.12.10     # 发布：登记 building → 构建 → 拆双包 → ready
npm run release:list              # 查看各版本状态、线上指针与报告数
npm run release:report -- r.json  # 接收一份浏览器报错（幂等）
npm run release:diagnose          # 按报告版本逐条定位，有待诊断项时退出码 2
npm run release:rollback -- 2026.12.9   # 回退线上指针到上一次完整公开发布包
npm run release:recover -- 2026.12.10   # 中断恢复：重建/续做未完成发布
```

诊断规则（核心）：

- **只按报告自带的发布版本**找同版本内部诊断包，不看当前线上指针。
  回退后旧报错仍按原发布诊断，不会被刚回退下来的新版包误判。
- 同版本诊断包还在生成、发布中断或尚未送达时，结论为「待诊断」（`pending`），
  绝不拿相邻版本的包顶替；运营概览与简报发布不被待诊断阻塞。
- 同版本包补齐后重新诊断即得到源码位置（`located`），结论注明依据的 `.map` 文件。
- 发布状态与报告持久化在 `releases/registry.json`（原子写入），
  原始报告另存于 `releases/reports/`；中断恢复后历史数据原样保留。

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 简报稿件 | `article` | 简报稿件 | 稿件标题、来源单号、刊号 |
| 版面编排 | `pagelayout` | 版面编排 | 版面位置、版心宽度、刊号 |
| 段落索引 | `paraindex` | 段落索引 | 首段文字、段落顺序、刊号 |
| 修订记录 | `revlog` | 修订记录 | 修订编号、修订原因、刊号 |
| 清样审读 | `proofread` | 清样审读 | 校样标记、审读范围、刊号 |
| 署名登记 | `signature` | 署名登记 | 署名文字、作者单位、刊号 |
| 配图说明 | `figurenote` | 配图说明 | 图注内容、图片编号、刊号 |
| 版本发行 | `publishver` | 版本发行 | 版本号、刊期、刊号 |
| 格式规范 | `stylenorm` | 格式规范 | 样式名称、适用栏目、刊号 |
| 摘录授权 | `citeauth` | 摘录授权 | 引文出处、授权期限、刊号 |
| 审读分工 | `taskassign` | 审读分工 | 审读岗位、负责版面、刊号 |
| 勘误管理 | `erratum` | 勘误管理 | 勘误编号、更正文字、刊号 |
| 刊期归档 | `filing` | 刊期归档 | 刊期编号、归档批号、刊号 |
| 栏目安排 | `columnplan` | 栏目安排 | 栏目名称、刊登顺序、刊号 |
| 预览审签 | `precheck` | 预览审签 | 预览标识、审签版本、刊号 |
| 发布清单 | `pubchecklist` | 发布清单 | 发布版本、公开目录、刊号 |
| 调试档案 | `debugfile` | 调试档案 | 构建标识、调试版本、刊号 |
| 编务交接 | `shiftlog` | 编务交接 | 交接时间、接班编辑、刊号 |

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 想回到初始数据：清掉浏览器里 `bulletin-desk:entries` 这一项，或调用 `resetModule(模块)`。
