# 四级单词 · CET-4 Words

> 一个**单文件、离线、零后端**的背单词应用：打开 `cet4-words.html` 就能背，数据全部内联在 HTML 里。
> A single-file, offline-first vocabulary trainer for China's CET-4 exam. No server, no build step at runtime — one HTML file holds the app, the word list and the audio index.

## 为什么是单文件

背单词工具最大的摩擦不在功能，在"要不要装个 App / 要不要注册"。这个项目的取舍是：**把应用、词库、音频索引全部塞进一个 HTML**，双击即用，能拷进 U 盘、发到微信、丢到任何静态托管上。

代价是首次构建产物约 4.5 MB（词库 1.4 MB + 应用逻辑 98 KB + 增强数据），换来的是零依赖、零网络、断网可用。

## 功能

| 模块 | 内容 |
|---|---|
| 复习 | 卡片式四选一，英中 / 中英双向切换，答错自动进错词本 |
| 选词 | 多词书并行规划，按高频 / 核心 / 常考三档筛选，可指定每日新词量 |
| 统计 | 四态统计（未学 / 学习中 / 已熟悉 / 已掌握）、遗忘曲线、连续打卡 |
| 我的 | 本地进度、词书切换、发音偏好、数据导入导出 |

几个设计细节：

- **词库构成**：5046 词，分四本——b1 核心 800、b2 拓展 3846、b3 875、b4 1200。同一个词可以出现在多本里，但进度只记一份。
- **进度按"词"共享**：同一个词在多本词书里只记一份进度，换书不丢历史。
- **三级发音降级**：优先播放自己的音频直链 → 失败退到浏览器语音合成 → 再失败退到拼读提示。
- **可扩展词书接口**：`REGISTER_BOOK({ id, name, words })`，后续接云词书或自定义词书走这里。

## 界面

四个视图，都在一个 HTML 文件里切换：

- **复习卡片** — 正面单词与音标，翻面看释义、例句、词根词缀；四个按钮对应"忘记了 / 模糊 / 认识 / 秒杀"。
- **选词规划** — 按词书和今日目标挑学习范围，可跳词、可加生词本。
- **统计页** — 遗忘曲线、连续天数、正确率趋势、每日新学与复习配比。
- **设置** — 深浅色主题、发音源切换、单日上限。

## 构建

需要 Node.js 16+（只用标准库，无 npm 依赖安装也能跑构建；`p2-*` 脚本才需要 `node-edge-tts`）。

在**仓库根目录**执行：

```bash
node build.mjs
# 产物：cet4-words.html（约 4.5 MB，含全部词库与增强数据）
```

产物是 `cet4-words.html`，直接双击打开。

构建做的事很朴素：读 `src/template.html`，把 `/*__WORDS__*/[]`、`/*__MIGRATE__*/{}`、`/*__AUDIO__*/{}`、`/*__ENRICH__*/{}`、`/*__APP__*/` 五个占位符替换成真实数据。

## 数据管线

`scripts/` 下是按阶段编号的一次性管线，不是构建必需——`data/` 里已经带了成品词库，日常改前端不用跑它们。

| 脚本 | 作用 |
|---|---|
| `p0-fetch-ecdict.mjs` | 从 ECDICT（MIT 协议）拉取词典 CSV |
| `p0-probe*.mjs` | 探测词库字段与可用性 |
| `p1-books.mjs` | 按词书切分、生成 `books-meta.json` |
| `p1-curated.mjs` | 人工校准的高频 / 核心 / 常考标记 |
| `p1-examples.mjs` | 例句抽取 |
| `p2-audio.mjs` | 用 Edge 神经语音批量生成英美双音 mp3（断点续跑 + 限速 + 重试） |
| `p2-upload.mjs` | 批量上传音频到自己的对象存储 / CDN，产出 `audio-map.json` |
| `p2-merge.mjs` | 合并音频索引 |
| `p3-audit.mjs` | 词库体检：缺字段、重复、异常长度 |
| `p3-enrich.mjs` | 词根词缀、同族词等增强数据 |
| `p3-simplify.mjs` | 释义简繁转换与精简（依赖 `opencc-js`） |

### 关于音频

仓库**不包含**那 1600 余条 mp3（英音 + 美音），也不包含音频直链表——原来的 `audio-map.json` 指向个人媒体空间，已替换为 `data/audio-map.example.json` 空模板。

想自己生成：跑 `p2-audio.mjs` 生成 mp3，传到任意可公网访问的存储，再按 `audio-map.example.json` 的格式写索引。**留空也能用**，前端会自动降级到浏览器语音合成。

## 目录

```
cet4-words/
├── build.mjs              构建：模板 + 数据 → 单文件 HTML
├── merge.mjs              词库合并工具
├── src/
│   ├── template.html      页面骨架与样式
│   └── app.js             应用逻辑（约 1200 行）
├── data/
│   ├── words-v2.json      成品词库（5046 词）
│   ├── words.json         早期版本词库
│   ├── books-meta.json    词书元信息
│   ├── core-gaps.json     核心词缺口清单
│   └── audio-map.example.json  音频索引模板
└── scripts/               数据管线 p0–p3
```

## 数据来源与协议

- 词典释义源自 [ECDICT](https://github.com/skywind3000/ECDICT)（MIT）。
- 词根词缀、同族词等增强字段参考 DictionaryByGPT4（CC-BY-SA-4.0，GPT-4 生成后人工抽查）。**这部分数据属于 share-alike 协议**，如果整库一起分发，需留意 CC-BY-SA 的传染性；只想宽松开源的话，可以只保留 ECDICT 部分。

## 许可证

代码 MIT。