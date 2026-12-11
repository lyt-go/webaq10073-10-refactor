# 打包审计台

登记打包审计剖面，记录构建前后各模块的引入链与最终体积分布。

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

生产预览运行 `npm run preview`。首页可前往路线图册、产物取证与预算复核或分包方案实测。

- 路线图册可分别打开三段剖面并核对浏览器加载记录。
- 产物取证与预算复核可读取当前构建资源和页面请求记录。
- 分包方案实测可运行依赖路径、产物差异、双语交接、分段报告和制品摘要五种场景。运行记录包含实际浏览器传输字节和业务结果，可选择一笔记录按预算签发并下载回执。

### 产物取证页（`audit-lab.html`）的清单与交班约定

- 图谱详情（`audit-lab/targets/graph-details.js`）与资源目录详情（`audit-lab/targets/catalogue.js`）
  共用 `audit-lab/targets/build-material.js` → `audit-lab/manifest-store.js` 的清单读取：
  清单按发布版本（`audit-lab/releases.js` 中的 `v1` 旧版 / `v2` 新版，材料位于
  `frontend/public/releases/<版本>/audit-build-manifest.json`）分槽缓存，同版本并发读取共享
  同一个 in-flight 请求；同一页面、同一生产版本成功读取后再次打开详情不再发起网络传输。
- 切换发布版本只改变后续读取的版本槽；旧版本迟到的清单响应只写回旧槽，不会覆盖当前版本材料，
  也不会让新旧两条业务链互相串用清单。每条采集证据都固定其 `releaseId`、清单地址与指纹，
  预算复核和签发报告沿证据链绑定发布版本。
- `audit-lab/manifest-diff.js` 按清单插入顺序枚举全部资源（不做前 N 条截断），
  计算新旧清单的新增/变更/移除；即使新增资源排在旧版已有资源之后，也会出现在
  “资源目录清单与版本差异”表中并可用关键字或“只看差异”查到。
- 台账仍保存在 `bundle-audit-desk:browser-evidence-v1`（`audit-lab/ledger.js`），
  在证据/复核/报告之外增加资源目录待办 `todos` 与交班链：旧目录待办可“按原记录完成旧版复核并签发”
  （路径 A），也可用新版全套材料另立复核并把旧待办置为 `closed-superseded`、收敛出唯一接续待办
  （路径 B）。同一复核最多签发一份报告，已结束/已签发的旧待办不能再办理，
  避免“旧目录待办 + 由它转来的一笔”重复签发；旧签发意见可用“按原证明核查”
  重算报告→复核→采集的实采字节、构建入口与清单指纹链。
- 页面暴露 `window.auditForensics`（`setRelease`、`openDetail`、`runCapture`、`store`、
  `listHandoverItems`、`verifyReport` 与 `actions`），供场景脚本驱动同一套核心语义。
- 开发服务器在执行过 `npm run build` 后，会通过 `vite.config.ts` 的开发中间件把
  `dist/audit-build-manifest.json` 挂到原始 `/audit-build-manifest.json` 地址；
  版本夹具则由 `public/releases/` 同时供 dev 与 preview 使用。

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 扫描记录 | `scan` | 扫描记录 | 扫描范围、入口文件、依赖深度 |
| 依赖图谱 | `graph` | 依赖图谱 | 根模块、直接依赖、传递依赖 |
| 补丁模块 | `polyfill` | 补丁模块 | 补丁名称、目标API、体积开销 |
| 转译记录 | `transpite` | 转译记录 | 源语法、目标语法、转换次数 |
| 压缩记录 | `minify` | 压缩记录 | 源文件、压缩算法、压缩比例 |
| 资源目录 | `assetdir` | 资源目录 | 目录路径、文件数量、总体积 |
| 类型文件 | `type_only` | 类型文件 | 声明路径、依赖声明、是否剥离 |
| 桶文件 | `barrel` | 桶文件 | 桶路径、重导出数、是否保留 |
| 外部依赖 | `external` | 外部依赖 | 包名、引入方式、打包结果 |
| 副作用模块 | `sidefx` | 副作用模块 | 模块路径、副作用类型、是否保留 |
| 二进制资源 | `binary` | 二进制资源 | 资源路径、原始体积、编码方式 |
| 环境变量 | `environment` | 环境变量 | 变量名、替换值、注入位置 |
| 产物体积 | `assetdir2` | 产物体积 | 产物路径、目标体积、是否通过 |
| 体积预算 | `size2` | 体积预算 | 预算项、设定上限、当前实际 |
| 审计报告 | `report3` | 审计报告 | 报告标题、审计范围、生成时刻 |
| 趋势分析 | `trend` | 趋势分析 | 分析对象、起始版本、终止版本 |
| 优化建议 | `advise` | 优化建议 | 建议对象、优化方向、预估收益 |
| 体积告警 | `alarm` | 体积告警 | 告警项、告警阈值、当前数值 |

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 想回到初始数据：清掉浏览器里 `bundle-audit-desk:entries` 这一项，或调用 `resetModule(模块)`。
