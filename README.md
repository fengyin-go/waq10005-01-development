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
