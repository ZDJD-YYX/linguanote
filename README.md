# 语笺 LinguaNote

个人使用的英语、日语、韩语学习与查阅网站。**M5 已上线**：Cloudflare Pages + Pages Functions + D1，HTTPS、单密码门、AI 讲解与口语、FSRS 复习、精读、练习与错题本均可在公网使用。

## 在线访问

- 地址：**https://linguanote.pages.dev**
- 生产登录口令：保存在本机 `.deploy-credentials.txt`（已 gitignore，Cloudflare 只保存 PBKDF2 哈希）
- 当前网络对 `workers.dev` 存在 DNS 污染，因此主入口使用 `pages.dev`；若后续绑定自有域名，可改为自定义域

## 当前状态（M5 完成）

### 已交付

- **公网部署**：Cloudflare Pages 静态前端 + Pages Functions API + D1 数据库，自动 HTTPS
- **访问安全**：单密码门、PBKDF2-SHA256（10 万次迭代）、JWT HttpOnly Cookie、登录限流
- **三语查阅**：英语全量 59,111 条、日语全量 215,940 条、韩语 223 条精选种子；统一搜索（词形还原、日语罗马字与韩语罗马字检索、中文反查）、考纲标签、语法库
- **学习闭环**：生词本、标签、Anki 兼容 CSV、FSRS 复习、笔记、统计
- **输入与练习**：精读划词、日/韩活用、603 道练习题、错题本与自动建卡；错题支持按题型/知识点筛选、掌握进度、近 7 天重犯提示与同类重练
- **学习诊断**：稳定卡片掌握度、练习正确率、错题掌握率、薄弱点 Top 3 与弱点驱动的今日处方；复习与练习支持深链直达
- **混淆词对决**：英语 7 组、日语 2 组、韩语 1 组常见易混词，每组 3 个不同场景二选一；错题/生词本优先排序，连对 3 次且覆盖 3 个场景才出库，答错回例句并可跳转跟读
- **错题短剧**：按本周/全部错题生成 6 幕连续短剧；每幕必须用语音（或打字降级）说出正确形式才能推进，错误不推进；结束给 30 秒复盘朗读与文本下载，剧本本机缓存
- **输出配额**：单独的自由表达录音页，按“录音时长 − 停顿”计算有效语音，≥10 秒才计入每周 15 分钟；首页显示剩余额度，诊断页未达标时优先提示补说
- **语音成长时间轴**：同一句录音按第 1/14/56 天聚合，比较语速、停顿、评分、节奏相似度与能量峰位置；支持完整 A/B 和差异最大 3 秒对比；复用跟读页的 IndexedDB 录音历史
- **语音笔友**：邀请制异步语音回信，60 秒录音 + 必填追问导出为 JSON 文件，朋友导入后回信；本地信箱、隐私检查与线程保存，不依赖公开用户池
- **遗忘预警雷达**：基于 FSRS 稳定度/到期/遗忘次数、近 7 天“忘记”与练习错题估算风险，逐词说明原因；提供最多 10 张、3 分钟的高危词微复习，评分直接回写 FSRS。风险是启发式提醒，不是精确遗忘测量
- **真实任务场景**：输入一句中文任务与截止时间，生成 5 分钟对话、关键词卡、预测追问和上场清单；支持三语、5 分钟计时、隐藏我的台词、TTS、复制/下载，场景保存在本机可离线打开
- **跟读纠错（英语）**：录音后 3 秒提示、词级漏词/多词、最小对立对、重音提示、语速与停顿评分；同一句两次波形并排对比，录音与历史保存在本机 IndexedDB
- **AI**：词条/语法 AI 讲解与例句、四场景口语对话（流式、纠错、语音输入与朗读）、翻译 AI 批改；每日 50 次配额。口语支持 0.8–1.2x 语速、提示密度（同时调整 AI 句长）、提示等待时长、逐条重听/慢速、纯文字模式，以及结束后的独立完成度（未使用提示的表达 / 总表达）
- **快捷入口**：OpenSearch 地址栏搜索、PWA manifest/Service Worker、剪贴板查询
- **运维**：用户数据每日备份脚本与 GitHub Actions 工作流、D1 Time Travel、Pages 版本回滚

### 数据说明

| 数据 | 生产 D1 | 本地全量 |
|---|---|---|
| 英语词条 | 59,111（全量） | 59,111 |
| 日语词条 | 215,940（全量） | 215,940 |
| 韩语词条 | 223 条精选种子 | 223 |
| 语法 | 240 条（每语种 80） | 240 |
| 练习题 | 603 条 | 603 |

生产库共 275,274 词条，FTS 索引行数与词条一致。日语全量已回填完成；韩语暂无公开全量数据源，当前为 223 条精选种子；后续可接入外部词典数据继续扩充。

### 后续可选

- 韩语词库接入外部词典数据继续扩充
- 绑定自有域名（当前 `pages.dev` 可直接使用）
- 将 GitHub Actions 备份工作流接入真实仓库并配置 `CLOUDFLARE_API_TOKEN`

## 本地开发

```bash
npm install
npm run db:build
npm run dev
```

- 本地前端：http://localhost:5173；本地 API：http://127.0.0.1:8788
- 本地口令：`lingua-note`；生产口令见 `.deploy-credentials.txt`
- AI 配置：`.env.local` 写入 `AI_API_BASE`、`AI_MODEL`、`AI_API_KEY`（已 gitignore）

### 完整词库导入（本地）

1. 将 `ecdict.csv` 与 `jmdict-eng-full.json.zip` 放入 `scripts/dev-data/raw/`。
2. `npm run import:data && npm run db:build`。

## 技术栈

| 层 | 技术 |
|---|---|
| 前端 | Vue 3 + TypeScript + Vite + Pinia + Vue Router + Element Plus |
| API | Hono + Cloudflare Pages Functions（TypeScript） |
| 数据库 | Cloudflare D1（SQLite + FTS5 trigram） |
| 间隔重复 | ts-fsrs 6（FSRS-6） |
| 分词 | 浏览器内置 Intl.Segmenter（正则回退） |
| AI | OpenAI 兼容接口（默认 DeepSeek `deepseek-chat`），服务端代理与 SSE |
| 测试 | Vitest |

## 生产命令

| 命令 | 说明 |
|---|---|
| `npm run build` | 类型检查与前端生产构建 |
| `npm run ipa:build` | 从 `scripts/dev-data/raw/ipa-dict/` 重新生成按首字母分片的英/美音标资产（原始词表取自 ipa-dict 的 en_UK.txt / en_US.txt） |
| `npm run deploy` | 构建并发布到 Pages 生产分支 |
| `npm run backup` | 导出 D1 用户数据（保留 14 天本地文件） |
| `npm test` | 运行 Vitest 单元测试 |

## 目录结构

```
E:\English
├── src/                    Vue 前端（查词、精读、练习、AI、生词本、复习、统计、设置）
├── server/                 Hono API、鉴权、搜索、FSRS、活用、练习、AI、D1 适配
├── functions/              Cloudflare Pages Functions 入口
├── worker/                 Workers 备用入口
├── shared/                 前后端共享类型
├── db/                     schema、D1 导入 SQL、本地数据库
├── scripts/                导入、导出、部署、备份与生产测试脚本
├── tests/                  Vitest 单元测试（139 个用例）
├── docs/                   01-09 项目文档套件
├── public/                 PWA、Service Worker、OpenSearch、图标、英/美音标分片与许可
├── prototype/              M0 高保真原型
├── wrangler.toml           Cloudflare Pages/Worker 配置
└── openapi.yaml            接口契约（32 个路径）
```

## 文档索引

需求、架构、库表、接口、测试与部署细则以 `docs/` 下编号文档为准；M5 的实际资源、密钥、备份与故障处置已写入部署手册。

| 文档 | 内容 |
|---|---|
| [01 需求分析说明书](docs/01-需求分析说明书.md) | 目标、范围与需求 |
| [02 概要设计说明书](docs/02-概要设计说明书.md) | 架构与模块划分 |
| [03 详细设计说明书](docs/03-详细设计说明书.md) | 页面、交互与关键实现 |
| [04 数据库设计说明书](docs/04-数据库设计说明书.md) | 表结构与索引 |
| [05 接口设计文档](docs/05-接口设计文档.md) | API 契约 |
| [06 原型设计](docs/06-原型设计.md) | 原型说明 |
| [07 测试计划与用例](docs/07-测试计划与用例.md) | 测试策略与执行记录 |
| [08 部署与运维手册](docs/08-部署与运维手册.md) | 部署、备份与故障处置 |
| [09 九个学习功能交付总览](docs/09-九个学习功能交付总览.md) | 九个学习功能的验收、边界与维护入口 |

## 数据来源与许可

- 英语：[ECDICT](https://github.com/skywind3000/ECDICT)（MIT）
- 英/美音标：[ipa-dict](https://github.com/open-dict-data/ipa-dict)（en_US 源自 CMUdict，MIT；en_UK 源自 ipacards，GPL-3.0），按词头过滤后生成 `public/data/ipa/en/*.json`，许可全文见 `/licenses/ipa-dict.txt` 与 `/licenses/GPL-3.0.txt`
- 日语：JMdict Simplified（原始数据 CC BY-SA 4.0，EDRDG）
- 韩语、语法、关联词与题库：项目自建种子内容

站点页脚固定展示来源与许可信息。
