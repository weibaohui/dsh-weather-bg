# dsh-weather-bg

[![GitHub Tag](https://img.shields.io/badge/GitHub-v0.2.0-blue)](https://github.com/weibaohui/dsh-weather-bg/tree/v0.2.0)

> dsh 插件 · 随天气变换对话窗背景动画：设置所在地，插件读 [Open-Meteo](https://open-meteo.com/) 公开天气接口，按当前天气状况在会话列上**动态随机生成**对应粒子背景动画——晴日金光浮尘、夜间星空流星、雨柱倾泻带溅起、雪花飘摇、雾带漂移、雷暴锯齿闪电。白昼黑夜随日出日落切换，每次天气切换都重新随机化粒子。画布透明，与对话内容共存。

## 特性

- 🌤️ **16 种天气条件** —— WMO 天气代码 + `is_day` 映射到 16 套粒子配方：
  - 晴·白昼（太阳 + 旋转光线 + 上浮金光尘）/ 晴·夜晚（星空 + 流星）
  - 少云·白昼 / 少云·夜晚（云团 + 星）
  - 阴（厚云层）/ 雾（横向雾带）
  - 毛毛雨 / 雨 / 暴雨（斜 streak + 落地溅起 ring）
  - 雨夹雪 / 雪 / 大雪 / 阵雪（摇摆飘落的软光点）
  - 雷暴（雨 + 锯齿闪电 + 全屏白闪）/ 雷暴伴冰雹（雨 + 闪电 + 弹跳雹粒）
  - 未知（浮尘兜底）
- 📍 **所在地搜索定位** —— 设置页输入城市名（中英文皆可），调 Open-Meteo 地理编码返回候选，点击设定。支持经纬度直接校验。
- 🔄 **定时刷新** —— 默认每 10 分钟拉一次天气（5–60 分钟可调），天气状况变化时经 SSE 推送给浮层换景，未变化不刷屏。拉取失败保留上次天气。
- 🎨 **明暗主题跟随** —— dsh 切深浅主题时画布背景叠色与粒子色调即时跟随（事件驱动，无轮询）。
- ⚡ **动态随机生成** —— 每次天气切换，每颗粒子的速度 / 尺寸 / 相位 / 漂移方向都重新随机化，同一天气每次重排都不一样。
- 🎚️ **可调** —— 透明度（5%–100%）、强度（粒子数 0.3–2.5×）、刷新周期、显示范围（除左侧栏 / 全屏）、忽略系统「减弱动态效果」。
- 🧪 **试演** —— 设置页可下拉预演任意天气的视觉效果，不切真实天气。
- 🛡️ **路由信任栅栏** —— 所有 HTTP / SSE 路由声明 `auth: 'required'`：DSH 0.3.x 由宿主准入并传入 owner peer，插件只校验 peer；旧宿主回退 `connection.requestRejection`（fail-closed），拒绝统一非空 JSON，任意网页无法跨站调你的 API。
- 📦 **零运行时依赖** —— 除可选的 `@weibaohui/dsh-plugin-kit` 事件枢纽外零 npm 运行时依赖；画布引擎纯 Canvas2D。

## 数据源

[Open-Meteo](https://open-meteo.com/) —— 官方公开天气接口，**免 API key、免注册、CORS 全开、CC-BY 4.0**：

- 天气：`https://api.open-meteo.com/v1/forecast` —— `current=weather_code,is_day,temperature_2m,relative_humidity_2m,wind_speed_10m` + `daily=sunrise,sunset`
- 地理：`https://geocoding-api.open-meteo.com/v1/search` —— 城市名 → 经纬度

宿主半体侧出站请求挂 8s 超时，失败永不拖垮宿主。

## 安装

0.2.0 按 owner 决定跳过 npm 发布（npm 上无此包），且未创建 GitHub Release v0.2.0。请从 [GitHub tag v0.2.0](https://github.com/weibaohui/dsh-weather-bg/tree/v0.2.0) 获取插件源码并在 DSH profile 中加载。

或本地开发：

```bash
cd ~/projects/ts/dsh-plugins/dsh-weather-bg
npm install
npm run build:client   # 生成 client/bundle.js
npm run check          # 语法检查
npm test               # 离线测试（含 0.3.0 鉴权契约回归）
```

## 使用

1. 安装后，dsh 设置页出现「天气背景」一项。
2. 在「所在地」搜索框输入城市名（如「北京」「上海」「Tokyo」「New York」），点「搜索」，从结果里点「设为所在地」。
3. 调整透明度（默认 45% 兼顾氛围与可读性）、强度、刷新周期。
4. 对话窗会话列即铺上对应天气的粒子背景。天气随所在地实时拉取并切换。
5. 想预览某种天气？在「试演天气」下拉选条件点「试演」；点「还原」回到真实天气。

## 架构

| 文件 | 职责 |
|---|---|
| `src/index.js` | 宿主半体：配置持久化（storageDomain `dsh_weather_bg`）、Open-Meteo 天气拉取 + 地理编码、SSE 广播、路由信任栅栏 |
| `client/engine.js` | 天气画布引擎（Canvas2D，零依赖）：16 套粒子配方（PRESETS）、6 种粒子 kind（rain/snow/cloud/fog/star/mote/hail）+ 太阳 / 闪电 / 流星叠加、DPR 封顶 1.5、sprite 缓存、rAF + dt 帧率无关 |
| `client/index.js` | 客户端半体：会话列插槽挂载（与 dsh-kb / dsh-matrix 同源三代壳层选择器）、明暗主题跟随、设置页、SSE 订阅 |
| `client/bundle.js` | 构建产物（`npm run build:client` 生成，宿主加载的就是它） |
| `scripts/build-client.mjs` | 把 engine.js + index.js + dsh-plugin-kit/client/source.js 内联成 bundle |
| `test/config.test.mjs` | 离线测试：配置归一化、WMO 代码映射、Open-Meteo 响应解析、PRESETS 完整性（19 项） |
| `demo/demo.html` | 独立 demo：手动切换 16 种条件预览，验证视觉效果 |

### 会话列插槽

浮层挂载对齐 dsh-kb / dsh-matrix 的「会话列插槽」方案：容器 div 追加为会话列（`[data-pane="conversation"]` / `[class*="centerCol"]` / `.dshDesktopConversationSurface`，三代壳层选择器同源）末尾子节点，宽高=列尺寸由浏览器布局给定——侧栏收缩/拖宽即时跟随，不做 JS 测宽、不做布局轮询。「全屏」区域把画布换成 `position:fixed`。幂等定时补位覆盖壳层晚挂载，不用 MutationObserver 热响应（避免与壳层重渲染自旋卡死）。

### 粒子系统

引擎是一个 preset 驱动的通用粒子系统：每个天气条件对应一个 PRESETS 条目，声明 `bg`（亮/暗背景叠色）、可选叠加层（`sun` / `lightning` / `shooting`）、若干 `layers`（每层一个 `kind` + 数量/速度/尺寸/调色板/漂移方向等随机化范围）。切换天气时按配方重建粒子池，每颗粒子的初始位置、速度、尺寸、相位都从范围内随机取——满足「动态随机生成」。

软粒子（snow/mote/star/hail）走离屏 sprite 缓存（每个调色板色预渲染一张 radial gradient 软光圆盘），运行期 `drawImage` 贴图，比每帧 `createRadialGradient` 快一个数量级。暴雨粒子数封顶 500 保帧率。

## 开发

```bash
npm run check          # 语法检查（src + client）
npm test               # 离线测试
npm run build:client   # 重新生成 bundle（改了 client/*.js 必须重跑）
node test/smoke-engine.mjs   # 引擎运行时冒烟（16 条件构造/切换/销毁）
node test/smoke-bundle.mjs   # bundle 工厂加载冒烟
```

demo 本地预览：

```bash
python3 -m http.server 8099
# 浏览器打开 http://localhost:8099/demo/demo.html
```

## 设计要点（来自系列插件真实事故）

- **storageDomain 表 spec 必须带 `valueSchema`** —— 缺了它存量记录一旦存在整个域打不开，`configTable` 永远 null，保存只落内存（dsh-matrix / dsh-fireworks 2026-09 翻车）。本插件每张表给 `valueSchema: { parse: (v) => v }` + `invalidRecords: 'backup-and-skip'`。
- **POST 保存先 `await domainPromise` 再 put** —— 启动瞬间的保存不能因 `configTable` 未就位而漏写。
- **客户端 `fetch` 对 4xx/5xx 不 reject** —— POST 配置必须 `if (!r.ok) throw`，失败时回读 GET 让面板弹回真实状态。
- **每条路由声明 `auth: 'required'` 并校验宿主传入的 owner peer**（旧宿主回退 `connection.requestRejection(req)`，fail-closed）—— 否则任意网页都能跨站调你的 API；DSH 0.3.0 已删除 `connection.requestRejection`，直接调用会变成宿主 400。
- **画布是替换元素，必须显式 CSS 宽高** —— `inset:0` + `width:auto` 只会用 backing store 固有尺寸（dsh-matrix 曾因此画布 1280px 盖住侧栏）。本插件写 `width:100%;height:100%`。
- **明暗主题用 MutationObserver 事件驱动，禁止轮询** —— 监听 `html`/`body` 的 attributes 变化即即时跟随；`matchMedia('(prefers-color-scheme: dark)')` 兜住 system 模式下的系统切换；初次挂载同步探测一次。
- **画布盒子变化只用自己的 ResizeObserver 盯自己** —— 不观察 html/body、不监听 window resize、不轮询。

## 版本兼容性

本插件与 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（`@deepseek-ai/dsh`）的版本对应关系：

| 插件版本 | 适配 dsh 版本 | 备注 |
|---------|--------------|------|
| 0.2.0 | 0.3.0-rc.4 | 适配 DSH 0.3 宿主鉴权契约：路由声明 `auth: 'required'` 并使用宿主传入的 owner peer；旧宿主保留 `connection.requestRejection` 回退（fail-closed），拒绝统一非空 JSON；隔离真机验证加载、API 200/401/403、设置页与粒子背景渲染均通过；按 owner 决定跳过 npm 发布 |
| 0.1.0 | 0.1.7-rc.2 | 首个版本（未发布）：天气背景 + 设置页 |

> **分发状态**：0.2.0 按 owner 决定跳过 npm 发布（npm 上无该包），且不创建 GitHub Release；保留 tag v0.2.0 供源码分发。

> **发版约定**：每次发布新版本时，请在上表追加一行，记录该插件版本实际验证所用的 `@deepseek-ai/dsh` 版本。`package.json` 的 `engines.dsh` 声明最低支持版本；本表记录实际验证版本，二者配合使用。

## License

MIT

## 致谢

- [Open-Meteo](https://open-meteo.com/) —— 官方公开天气与地理编码接口（CC-BY 4.0，免 key）
- dsh-matrix / dsh-fireworks —— 同系列画布动画插件，本插件的会话列插槽方案与构建脚本同源
