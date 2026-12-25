'use strict'

/**
 * dsh-weather-bg — Client half
 *
 * 往会话列里挂一块透明画布（容器插槽 absolute:inset:0，pointer-events:none，
 * z-index 低于设置浮层），天气引擎（client/engine.js）在其中按当前天气渲染
 * 对应粒子背景——晴日金光浮尘、夜间星空流星、雨柱倾泻带溅起、雪花飘摇、
 * 雷暴锯齿闪电。画布本身透明，对话内容透过来；canvas.style.opacity 是
 * 「天气与代码共存」的总旋钮。
 *
 * 挂载方式对齐知识库 dsh-kb / dsh-matrix 的「会话列插槽」方案：容器 div
 * 追加为会话列（[data-pane="conversation"] / [class*="centerCol"] /
 * .dshDesktopConversationSurface，三代壳层选择器同源）末尾子节点，宽高=
 * 列尺寸由浏览器布局给定——侧栏收缩/拖宽即时跟随，不做 JS 测宽、不做
 * 布局轮询。「全屏」区域把画布换成 position:fixed（fixed 不受 relative
 * 祖先影响，仍锚视口）。探测不到会话列的外来壳层定时重试。
 *
 * 设置页（settings.section）：所在地搜索定位、透明度、强度、刷新周期、
 * 显示范围、天气状况试演、引擎实时状态。配置经 /dsh-weather-bg/api/config
 * 读写，宿主持久化到 storageDomain；天气经 EventSource 订阅宿主 SSE
 * （/dsh-weather-bg/api/stream）抵达：
 *
 *   { kind: 'weather', weather: {condition, temperature, isDay, ...} }
 *     → 引擎 setCondition 切换粒子配方
 *   { kind: 'preview', condition } → 设置页试演（覆盖真实天气）
 *
 * engine.js 由构建脚本内联进本文件所在工厂作用域（bundle 中 createWeatherEngine
 * / PRESETS 为名直接可用）；本文件是动态插件的源真身，client/bundle.js 由
 * npm run build:client 生成。
 */

const LOCALE_NS = 'settings.dshWeatherBg'

const ZH = {
  nav: '天气背景',
  title: '随天气变换对话窗背景',
  intro: '设置你的所在地，插件读 Open-Meteo 公开天气接口，按当前天气状况在对话窗铺上对应粒子背景——晴日金光浮尘、夜间星空流星、雨柱倾泻带溅起、雪花飘摇、雾带漂移、雷暴锯齿闪电。白昼黑夜随日出日落切换，每次天气切换都重新随机化粒子。画布透明，与对话内容共存。',
  enabled: '天气背景',
  enabledHint: '关闭后画布收起，界面恢复原样。',
  location: '所在地',
  locationHint: '搜索城市名设定所在地，天气按此拉取。未定位时只显浮尘兜底。',
  locationSearch: '搜索城市',
  locationSearchBtn: '搜索',
  locationSearching: '搜索中…',
  locationEmpty: '未设置所在地',
  locationNone: '请先在上方搜索并选择一个城市',
  locationResults: '搜索结果',
  locationUse: '设为所在地',
  locationSet: '已设为所在地',
  opacity: '透明度',
  opacityHint: '画布整体不透明度（5%–100%）。越低越克制，越高越沉浸——默认 45% 兼顾氛围与可读性。',
  intensity: '强度',
  intensityHint: '粒子数量与尺寸缩放（0.3–2.5）。雨雪更密、云更厚——暴雨建议保持 1 上下以免卡顿。',
  refreshMins: '刷新周期',
  refreshMinsHint: '天气刷新间隔（5–60 分钟）。Open-Meteo 免 key，但太频繁无意义——默认 10 分钟。',
  region: '显示范围',
  regionHint: '除左侧栏：会话列表保持干净，其余区域铺天气（默认）。',
  regionFullscreen: '全屏',
  regionNoLeft: '除左侧栏',
  test: '试演天气',
  testHint: '不切真实天气，仅在本地预演任意天气的视觉效果。',
  testApply: '试演',
  testClear: '还原',
  status: '状态',
  statusOn: '正在渲染',
  statusOff: '已暂停',
  statusLoc: '所在地',
  statusWeather: '当前天气',
  statusTemp: '温度',
  statusHumidity: '湿度',
  statusWind: '风速',
  statusDay: '白昼',
  statusNight: '夜晚',
  statusSunrise: '日出',
  statusSunset: '日落',
  statusFetched: '更新于',
  statusLive: '已连接宿主天气流',
  statusConnecting: '正在连接宿主天气流…',
  statusOff2: '未连接（宿主插件未启用或页面刚加载）',
  statusNoLoc: '未定位 · 请在上方搜索城市',
  statusPending: '正在拉取天气…',
  statusError: '天气拉取失败：{msg}（保留上次天气）',
  loading: '正在加载配置…',
  save: '保存',
  saved: '已保存 ✓',
  retry: '重试',
  reducedMotion: '检测到系统「减弱动态效果」偏好，天气背景已暂停；开启下方「忽略系统减弱动态效果」可强制渲染，或在 系统设置 → 辅助功能 → 显示 中关闭该偏好（需刷新页面）。',
  ignoreReducedMotion: '忽略系统「减弱动态效果」',
  ignoreReducedMotionHint: '开启后即使系统偏好减弱动态效果，也照常渲染。',
  condClearDay: '晴·白昼',
  condClearNight: '晴·夜晚',
  condPartlyCloudyDay: '少云·白昼',
  condPartlyCloudyNight: '少云·夜晚',
  condOvercast: '阴',
  condMist: '轻雾',
  condFog: '雾',
  condRimeFog: '雾凇雾',
  condHaze: '霾',
  condSandstorm: '沙尘暴',
  condDrizzle: '毛毛雨',
  condDenseDrizzle: '密毛毛雨',
  condFreezingDrizzle: '冻毛毛雨',
  condRain: '雨',
  condHeavyRain: '暴雨',
  condFreezingRain: '冻雨',
  condSunShower: '太阳雨',
  condSleet: '雨夹雪',
  condSnow: '雪',
  condHeavySnow: '大雪',
  condSnowGrains: '米雪',
  condSnowShower: '阵雪',
  condBlizzard: '暴风雪',
  condHail: '冰雹',
  condThunderstorm: '雷暴',
  condThunderstormHail: '雷暴伴冰雹',
  condAurora: '极光',
  condRainbow: '彩虹',
  condHeatShimmer: '热浪',
  condTornado: '龙卷风',
  condWindy: '大风',
  condUnknown: '未知',
}

const EN = {
  nav: 'Weather BG',
  title: 'Weather-driven chat backdrop',
  intro: 'Set your location; the plugin reads the public Open-Meteo weather API and lays a particle backdrop on the chat window matching the current condition — golden motes for clear day, starfield with shooting stars at night, slanting rain with splashes, drifting snowflakes, fog bands, jagged lightning in storms. Day/night follows sunrise/sunset; every weather switch re-randomizes the particles. The canvas is transparent so dialogue stays readable.',
  enabled: 'Weather backdrop',
  enabledHint: 'When off, the canvas is hidden entirely.',
  location: 'Location',
  locationHint: 'Search a city to set your location; weather is fetched for it. Unset shows only a dust fallback.',
  locationSearch: 'Search city',
  locationSearchBtn: 'Search',
  locationSearching: 'Searching…',
  locationEmpty: 'No location set',
  locationNone: 'Search and pick a city above first',
  locationResults: 'Results',
  locationUse: 'Set as location',
  locationSet: 'Location set',
  opacity: 'Opacity',
  opacityHint: 'Canvas opacity (5%–100%). Lower is restrained, higher is immersive — 45% by default balances mood and readability.',
  intensity: 'Intensity',
  intensityHint: 'Particle count & size scale (0.3–2.5). Denser rain/snow, thicker clouds — keep near 1 for heavy rain to avoid lag.',
  refreshMins: 'Refresh',
  refreshMinsHint: 'Weather refresh interval (5–60 min). Open-Meteo is keyless; too frequent is pointless — 10 min by default.',
  region: 'Display region',
  regionHint: 'No left rail: keep the session list clean, weather everywhere else (default).',
  regionFullscreen: 'Fullscreen',
  regionNoLeft: 'No left rail',
  test: 'Preview',
  testHint: 'Does not change real weather; previews any condition visually.',
  testApply: 'Preview',
  testClear: 'Restore',
  status: 'Status',
  statusOn: 'Rendering',
  statusOff: 'Paused',
  statusLoc: 'Location',
  statusWeather: 'Condition',
  statusTemp: 'Temp',
  statusHumidity: 'Humidity',
  statusWind: 'Wind',
  statusDay: 'day',
  statusNight: 'night',
  statusSunrise: 'Sunrise',
  statusSunset: 'Sunset',
  statusFetched: 'Updated',
  statusLive: 'Connected to host weather stream',
  statusConnecting: 'Connecting to host weather stream…',
  statusOff2: 'Not connected (host plugin disabled or page just loaded)',
  statusNoLoc: 'No location · search a city above',
  statusPending: 'Fetching weather…',
  statusError: 'Weather fetch failed: {msg} (last weather retained)',
  loading: 'Loading config…',
  save: 'Save',
  saved: 'Saved ✓',
  retry: 'Retry',
  reducedMotion: 'Your system prefers reduced motion — the backdrop is paused. Turn on "Ignore reduced motion" below to force it, or change the OS accessibility setting (then refresh).',
  ignoreReducedMotion: 'Ignore system "reduce motion"',
  ignoreReducedMotionHint: 'Keep rendering even when the OS prefers reduced motion.',
  condClearDay: 'Clear · day',
  condClearNight: 'Clear · night',
  condPartlyCloudyDay: 'Partly cloudy · day',
  condPartlyCloudyNight: 'Partly cloudy · night',
  condOvercast: 'Overcast',
  condMist: 'Mist',
  condFog: 'Fog',
  condRimeFog: 'Rime fog',
  condHaze: 'Haze',
  condSandstorm: 'Sandstorm',
  condDrizzle: 'Drizzle',
  condDenseDrizzle: 'Dense drizzle',
  condFreezingDrizzle: 'Freezing drizzle',
  condRain: 'Rain',
  condHeavyRain: 'Heavy rain',
  condFreezingRain: 'Freezing rain',
  condSunShower: 'Sun shower',
  condSleet: 'Sleet',
  condSnow: 'Snow',
  condHeavySnow: 'Heavy snow',
  condSnowGrains: 'Snow grains',
  condSnowShower: 'Snow shower',
  condBlizzard: 'Blizzard',
  condHail: 'Hail',
  condThunderstorm: 'Thunderstorm',
  condThunderstormHail: 'Thunderstorm w/ hail',
  condUnknown: 'Unknown',
}

const LOCALE_DICT = { zh: ZH, en: EN }
// API 基址随页面走：子路径反代（如 https://host/app/dsh/）下，绝对路径 /dsh-weather-bg/api
// 会打到站点根而 404。与宿主官方客户端一致，用 document.baseURI 推导（dsh-sync#14 同款）。
const API = (() => {
  try {
    const base = (typeof document !== 'undefined' && document.baseURI) || (typeof location !== 'undefined' ? location.href : '/')
    return new URL('dsh-weather-bg/api', new URL('.', base)).pathname.replace(/\/+$/, '')
  } catch { return '/dsh-weather-bg/api' }
})()

const REGION_ORDER = ['no-left', 'fullscreen']
const REGION_LABEL_KEYS = { 'no-left': 'regionNoLeft', fullscreen: 'regionFullscreen' }

const COND_ORDER = [
  'clear-day', 'clear-night', 'partly-cloudy-day', 'partly-cloudy-night',
  'overcast', 'mist', 'fog', 'rime-fog', 'haze', 'sandstorm',
  'drizzle', 'dense-drizzle', 'freezing-drizzle',
  'rain', 'heavy-rain', 'freezing-rain', 'sun-shower',
  'sleet', 'snow', 'heavy-snow', 'snow-grains', 'snow-shower', 'blizzard',
  'hail', 'thunderstorm', 'thunderstorm-hail',
  'aurora', 'rainbow', 'heat-shimmer', 'tornado', 'windy', 'unknown',
]
const COND_LABEL_KEYS = {
  'clear-day': 'condClearDay', 'clear-night': 'condClearNight',
  'partly-cloudy-day': 'condPartlyCloudyDay', 'partly-cloudy-night': 'condPartlyCloudyNight',
  'overcast': 'condOvercast', 'mist': 'condMist', 'fog': 'condFog', 'rime-fog': 'condRimeFog',
  'haze': 'condHaze', 'sandstorm': 'condSandstorm',
  'drizzle': 'condDrizzle', 'dense-drizzle': 'condDenseDrizzle', 'freezing-drizzle': 'condFreezingDrizzle',
  'rain': 'condRain', 'heavy-rain': 'condHeavyRain', 'freezing-rain': 'condFreezingRain', 'sun-shower': 'condSunShower',
  'sleet': 'condSleet', 'snow': 'condSnow', 'heavy-snow': 'condHeavySnow', 'snow-grains': 'condSnowGrains',
  'snow-shower': 'condSnowShower', 'blizzard': 'condBlizzard', 'hail': 'condHail',
  'thunderstorm': 'condThunderstorm', 'thunderstorm-hail': 'condThunderstormHail',
  'aurora': 'condAurora', 'rainbow': 'condRainbow', 'heat-shimmer': 'condHeatShimmer',
  'tornado': 'condTornado', 'windy': 'condWindy', 'unknown': 'condUnknown',
}

/** 三代壳层的会话列选择器（与 dsh-kb / dsh-matrix 同源）。 */
const COLUMN_SELECTOR = '[data-pane="conversation"], [class*="centerCol"], .dshDesktopConversationSurface'
/** 插槽在位期间挂在 html 上：CSS 借此把会话列设为插槽的定位基准。 */
const LIVE_ATTR = 'data-dsh-weather-bg-live'

function ensureSlotStyle() {
  if (typeof document === 'undefined' || document.getElementById('dsh-weather-bg-style')) return
  const st = document.createElement('style')
  st.id = 'dsh-weather-bg-style'
  st.textContent = [
    `html[${LIVE_ATTR}] [data-pane="conversation"],html[${LIVE_ATTR}] [class*="centerCol"],` +
      `html[${LIVE_ATTR}] .dshDesktopConversationSurface{position:relative}`,
    '[data-dsh-weather-bg-slot]{position:absolute;inset:0;pointer-events:none}',
  ].join('\n')
  document.head.appendChild(st)
}

// ── 天气背景浮层 ─────────────────────────────────────────────────────────

function mountOverlay() {
  ensureSlotStyle()
  const canvas = document.createElement('canvas')
  canvas.setAttribute('data-dsh-weather-bg', '')
  const engine = createWeatherEngine(canvas, {})
  let region = 'no-left'
  let slot = null

  /** 按区域同步画布定位。保留 display（setEnabled 会临时藏起画布）。
   *  画布是替换元素，必须显式给 CSS 宽高——inset:0 + width:auto 只会用
   *  backing store 的固有尺寸（dsh-matrix 同款坑）。 */
  const syncRegion = () => {
    const display = canvas.style.display
    canvas.style.cssText = (region === 'fullscreen'
      ? 'position:fixed;left:0;top:0;width:100vw;height:100vh;'
      : 'position:absolute;left:0;top:0;width:100%;height:100%;')
      + 'pointer-events:none;z-index:2147482000'
    canvas.style.display = display
    engine.resize()
  }

  // 插槽安放：容器 div 追加为会话列末尾子节点，React 壳层不管理它。
  // 有意不用 MutationObserver 热响应——它与壳层重渲染互相触发会形成微任务级
  // 自旋卡死页面（dsh-gaokao v0.9.1 实测），幂等的定时补位已足够覆盖晚挂载。
  const place = () => {
    if (slot && slot.isConnected) return
    const column = document.querySelector(COLUMN_SELECTOR)
    if (!column) return
    try { if (slot) slot.remove() } catch {}
    slot = document.createElement('div')
    slot.setAttribute('data-dsh-weather-bg-slot', '')
    slot.appendChild(canvas)
    column.appendChild(slot)
    document.documentElement.setAttribute(LIVE_ATTR, '')
    syncRegion()
  }
  place()
  const timers = [200, 600, 1500].map((ms) => setTimeout(place, ms))
  const retry = setInterval(place, 2000)

  const applyRegion = (r) => {
    region = REGION_ORDER.includes(r) ? r : 'no-left'
    syncRegion()
  }
  applyRegion(region)

  const onVisibility = () => engine.setEnabled(!document.hidden && overlayEnabled)
  document.addEventListener('visibilitychange', onVisibility)

  // 画布盒子一变（窗口缩放/侧栏折叠/区域切换）就重排引擎：RO 盯画布自身，
  // 精确且零空转——不再监听 window resize、不再观察 html/body、不再轮询。
  let ro = null
  if (typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver(() => engine.resize())
    ro.observe(canvas)
  }

  let overlayEnabled = true
  return {
    engine,
    setEnabled(v) {
      overlayEnabled = !!v
      engine.setEnabled(overlayEnabled && !document.hidden)
      canvas.style.display = overlayEnabled ? '' : 'none'
    },
    setRegion: applyRegion,
    dispose() {
      timers.forEach(clearTimeout)
      clearInterval(retry)
      if (ro) ro.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
      try { document.documentElement.removeAttribute(LIVE_ATTR) } catch {}
      try { if (slot) slot.remove() } catch {}
      engine.dispose()
    },
  }
}

// ── 设置页 ───────────────────────────────────────────────────────────────

function WeatherPanel({ t }) {
  const h = React.createElement
  const [config, setConfig] = React.useState(null)
  const [loadError, setLoadError] = React.useState(false)
  const [savedTick, setSavedTick] = React.useState(false)
  const [liveState, setLiveState] = React.useState('connecting')
  const [weather, setWeather] = React.useState(null)
  const [weatherError, setWeatherError] = React.useState(null)
  const [stats, setStats] = React.useState(null)
  const [query, setQuery] = React.useState('')
  const [results, setResults] = React.useState(null)
  const [searching, setSearching] = React.useState(false)
  const [searchError, setSearchError] = React.useState('')

  const load = React.useCallback(() => {
    setLoadError(false)
    fetch(API + '/config', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('bad status'))))
      .then((cfg) => setConfig(cfg))
      .catch(() => setLoadError(true))
  }, [])

  React.useEffect(() => { load() }, [load])

  // 引擎状态 + 天气快照轮询，1s 一次
  React.useEffect(() => {
    const timer = setInterval(() => {
      const rt = window.__dshWeatherBg
      if (rt) {
        setLiveState(rt.liveState())
        setStats(rt.stats())
        setWeather(rt.weather())
        setWeatherError(rt.weatherError())
      }
    }, 1000)
    return () => clearInterval(timer)
  }, [])

  const save = (next) => {
    setConfig(next)
    fetch(API + '/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(next),
    }).then((r) => {
      if (!r.ok) throw new Error('bad status')
      setSavedTick(true)
      setTimeout(() => setSavedTick(false), 1500)
      if (window.__dshWeatherBg) window.__dshWeatherBg.applyConfig(next)
    }).catch(() => load()) // 保存失败不假装成功：回读宿主真实配置
  }

  const doSearch = () => {
    const q = (query || '').trim()
    if (q === '') return
    setSearching(true)
    setSearchError('')
    setResults(null)
    fetch(API + '/locate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: q }),
    }).then((r) => (r.ok ? r.json() : Promise.reject(new Error('bad status'))))
      .then((data) => { setResults(data.results || []) })
      .catch((e) => { setSearchError((e && e.message) || 'failed') })
      .finally(() => setSearching(false))
  }

  const pickLocation = (r) => {
    const next = Object.assign({}, config, {
      location: { name: r.name, lat: r.lat, lng: r.lng, country: r.country, admin1: r.admin1 },
    })
    save(next)
    setResults(null)
    setQuery('')
  }

  const previewCondition = (c) => {
    if (window.__dshWeatherBg) window.__dshWeatherBg.preview(c)
  }
  const clearPreview = () => {
    if (window.__dshWeatherBg) window.__dshWeatherBg.preview(null)
  }

  if (config === null && !loadError) return h('p', { style: { opacity: 0.7 } }, t('loading'))
  if (loadError && config === null) {
    return h('div', null,
      h('p', { style: { color: 'var(--dsw-alias-label-error, #e06c75)' } }, t('statusOff2')),
      h('button', { type: 'button', onClick: load }, t('retry')))
  }

  const reducedMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

  const row = { display: 'flex', alignItems: 'center', gap: '10px', padding: '8px 0', borderBottom: '1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.15))' }
  const label = { flex: 1, fontSize: '13px' }
  const hint = { display: 'block', opacity: 0.6, fontSize: '12px', marginTop: '2px' }
  const num = { fontSize: '12px', minWidth: '44px', textAlign: 'right' }
  const btn = { fontSize: '12px', padding: '4px 10px', borderRadius: '6px', border: '1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.3))', background: 'transparent', color: 'inherit', cursor: 'pointer' }

  const sliderRow = (key, labelKey, hintKey, min, max, step, fmt) => h('div', { style: row },
    h('span', { style: label }, t(labelKey), h('span', { style: hint }, t(hintKey))),
    h('input', {
      type: 'range', min, max, step, value: config[key],
      onChange: (e) => save(Object.assign({}, config, { [key]: Number(e.target.value) })),
    }),
    h('code', { style: num }, fmt(config[key])))

  const loc = config.location
  const condLabel = weather && weather.condition ? t(COND_LABEL_KEYS[weather.condition] || 'condUnknown') : '—'

  return h('div', { style: { maxWidth: '560px' } },
    h('p', { style: { opacity: 0.75, fontSize: '13px', lineHeight: 1.6 } }, t('intro')),

    reducedMotion && !config.ignoreReducedMotion && h('p', { style: { color: 'var(--dsw-alias-label-warning, #d19a66)', fontSize: '12px' } }, t('reducedMotion')),

    // 总开关
    h('div', { style: row },
      h('span', { style: label }, t('enabled'), h('span', { style: hint }, t('enabledHint'))),
      h('input', {
        type: 'checkbox', checked: !!config.enabled,
        onChange: (e) => save(Object.assign({}, config, { enabled: e.target.checked })),
      })),

    // 忽略系统「减弱动态效果」
    h('div', { style: row },
      h('span', { style: label }, t('ignoreReducedMotion'), h('span', { style: hint }, t('ignoreReducedMotionHint'))),
      h('input', {
        type: 'checkbox', checked: !!config.ignoreReducedMotion,
        onChange: (e) => save(Object.assign({}, config, { ignoreReducedMotion: e.target.checked })),
      })),

    // 所在地
    h('div', { style: Object.assign({}, row, { flexDirection: 'column', alignItems: 'stretch' }) },
      h('span', { style: label }, t('location'), h('span', { style: hint }, t('locationHint'))),
      h('div', { style: { display: 'flex', gap: '8px', marginTop: '6px' } },
        h('input', {
          type: 'text', value: query, placeholder: t('locationSearch'),
          onChange: (e) => setQuery(e.target.value),
          onKeyDown: (e) => { if (e.key === 'Enter') doSearch() },
          style: { flex: 1, fontSize: '13px', padding: '6px 10px', borderRadius: '6px', border: '1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.3))', background: 'transparent', color: 'inherit' },
        }),
        h('button', { type: 'button', onClick: doSearch, style: btn }, searching ? t('locationSearching') : t('locationSearchBtn'))),
      h('p', { style: { fontSize: '12px', opacity: 0.75, marginTop: '6px' } },
        loc ? '📍 ' + (loc.name || loc.admin1 || '') + (loc.country ? ' · ' + loc.country : '') + '  ' + loc.lat.toFixed(2) + ', ' + loc.lng.toFixed(2) : t('locationEmpty')),
      searchError && h('p', { style: { color: 'var(--dsw-alias-label-error, #e06c75)', fontSize: '12px' } }, searchError),
      results && results.length === 0 && h('p', { style: { fontSize: '12px', opacity: 0.6 } }, '—'),
      results && results.length > 0 && h('div', { style: { marginTop: '6px' } },
        h('p', { style: { fontSize: '12px', opacity: 0.6, margin: '0 0 4px' } }, t('locationResults')),
        results.map((r, i) => h('div', { key: i, style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '4px 0', borderBottom: '1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.1))' } },
          h('span', { style: { fontSize: '12px' } }, r.name + (r.admin1 ? ' · ' + r.admin1 : '') + (r.country ? ' · ' + r.country : '')),
          h('button', { type: 'button', onClick: () => pickLocation(r), style: btn }, t('locationUse')))))),

    // 透明度 —— 主角旋钮
    sliderRow('opacity', 'opacity', 'opacityHint', 0.05, 1, 0.05, (v) => Math.round(v * 100) + '%'),
    sliderRow('intensity', 'intensity', 'intensityHint', 0.3, 2.5, 0.1, (v) => v.toFixed(1) + '×'),
    sliderRow('refreshMins', 'refreshMins', 'refreshMinsHint', 5, 60, 1, (v) => v + 'min'),

    // 显示范围
    h('div', { style: row },
      h('span', { style: label }, t('region'), h('span', { style: hint }, t('regionHint'))),
      h('select', {
        value: config.region || 'no-left',
        style: { fontSize: '12px', padding: '4px 8px', borderRadius: '6px', border: '1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.3))', background: 'transparent', color: 'inherit' },
        onChange: (e) => save(Object.assign({}, config, { region: e.target.value })),
      },
        REGION_ORDER.map((name) => h('option', { key: name, value: name }, t(REGION_LABEL_KEYS[name]))))),

    // 试演天气
    h('div', { style: Object.assign({}, row, { flexDirection: 'column', alignItems: 'stretch' }) },
      h('span', { style: label }, t('test'), h('span', { style: hint }, t('testHint'))),
      h('div', { style: { display: 'flex', gap: '8px', marginTop: '6px' } },
        h('select', {
          id: 'dsh-weather-bg-test', defaultValue: 'clear-day',
          style: { flex: 1, fontSize: '12px', padding: '4px 8px', borderRadius: '6px', border: '1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.3))', background: 'transparent', color: 'inherit' },
        },
          COND_ORDER.map((c) => h('option', { key: c, value: c }, t(COND_LABEL_KEYS[c])))),
        h('button', { type: 'button', onClick: () => { const s = document.getElementById('dsh-weather-bg-test'); if (s) previewCondition(s.value) }, style: btn }, t('testApply')),
        h('button', { type: 'button', onClick: clearPreview, style: btn }, t('testClear')))),

    // 状态
    h('h4', { style: { margin: '18px 0 4px', fontSize: '13px' } }, t('status')),
    h('p', { style: { fontSize: '12px', opacity: 0.75 } },
      stats && stats.running ? '🟢 ' + t('statusOn') : '⚫ ' + t('statusOff'),
      ' · ',
      liveState === 'live' ? '🟢 ' + t('statusLive')
        : liveState === 'connecting' ? '🟡 ' + t('statusConnecting')
        : '🔴 ' + t('statusOff2')),
    !loc && h('p', { style: { fontSize: '12px', opacity: 0.75, color: 'var(--dsw-alias-label-warning, #d19a66)' } }, t('statusNoLoc')),
    weatherError && h('p', { style: { fontSize: '12px', color: 'var(--dsw-alias-label-error, #e06c75)' } }, t('statusError', { msg: weatherError })),
    weather && h('div', { style: { fontSize: '12px', opacity: 0.8, lineHeight: 1.7 } },
      h('div', null, '🌡️ ' + t('statusWeather') + ': ' + condLabel + (weather.isDay === 1 ? ' · ' + t('statusDay') : weather.isDay === 0 ? ' · ' + t('statusNight') : '')),
      weather.temperature !== null && h('div', null, '🌡️ ' + t('statusTemp') + ': ' + weather.temperature + '°C'),
      weather.humidity !== null && h('div', null, '💧 ' + t('statusHumidity') + ': ' + weather.humidity + '%'),
      weather.windSpeed !== null && h('div', null, '🌬️ ' + t('statusWind') + ': ' + weather.windSpeed + 'km/h'),
      weather.sunrise && h('div', null, '🌅 ' + t('statusSunrise') + ': ' + weather.sunrise.slice(11)),
      weather.sunset && h('div', null, '🌇 ' + t('statusSunset') + ': ' + weather.sunset.slice(11)),
      weather.fetchedAt && h('div', null, '🕐 ' + t('statusFetched') + ': ' + new Date(weather.fetchedAt).toLocaleTimeString())),
    stats && h('p', { style: { fontSize: '12px', opacity: 0.6 } },
      stats.particles + ' particles · ' + stats.fps + ' fps · frame ' + stats.frameMs + 'ms · ' + t(COND_LABEL_KEYS[stats.condition] || stats.condition)),
    savedTick && h('span', { style: { fontSize: '12px', color: 'var(--dsw-alias-label-success, #5cd6a8)' } }, t('saved')))
}

// ── 插件入口 ─────────────────────────────────────────────────────────────

module.exports = {
  name: '@weibaohui/dsh-weather-bg',
  inject: ['slots', 'locale'],

  apply(ctx) {
    const slots = ctx.get('slots')
    if (slots === undefined) return
    const locale = ctx.get('locale')
    const tRaw = locale && typeof locale.bind === 'function' ? locale.bind(LOCALE_NS) : null
    const t = (key, vars) => {
      let out = (tRaw && tRaw(key)) || ZH[key] || key
      if (vars) for (const [k, v] of Object.entries(vars)) out = out.split('{' + k + '}').join(String(v))
      return out
    }
    if (locale && typeof locale.register === 'function') {
      ctx.effect(() => locale.register(LOCALE_NS, LOCALE_DICT))
    }

    // ── 天气浮层 + 引擎 ────────────────────────────────────────────────
    const overlay = mountOverlay()
    ctx.effect(() => () => overlay.dispose(), 'dsh-weather-bg: overlay')

    // ── 深浅主题自适应（事件驱动，无轮询）───────────────────────────────
    // 主判据走 dsh 官方主题属性（html[data-ds-theme-source] /
    // body[data-ds-dark-theme]），属性缺席回退 elementFromPoint 采样；
    // MutationObserver 即时跟随宿主切主题，matchMedia 兜住 system 模式下的
    // 系统深浅切换（与 dsh-matrix 同款）。
    let tone = 'dark'
    const detectTone = () => {
      try {
        const root = document.documentElement
        const body = document.body
        const source = (root.getAttribute('data-ds-theme-source') || '').toLowerCase()
        if (source === 'dark') return 'dark'
        if (source === 'light') return 'light'
        if (body && body.hasAttribute('data-ds-dark-theme')) return 'dark'
        let el = document.elementFromPoint(Math.floor(innerWidth / 2), Math.floor(innerHeight * 0.55))
        let guard = 0
        while (el && guard++ < 12) {
          const bg = getComputedStyle(el).backgroundColor
          const m = bg && bg.match(/rgba?\(([^)]+)\)/)
          if (m) {
            const parts = m[1].split(',').map((s) => Number(s.trim()))
            const [r, g, b] = parts
            const a = parts.length > 3 ? parts[3] : 1
            if (Number.isNaN(r) || a === 0) { el = el.parentElement; continue }
            return (0.2126 * r + 0.7152 * g + 0.0722 * b) > 150 ? 'light' : 'dark'
          }
          el = el.parentElement
        }
      } catch { /* 采样失败保持当前色调 */ }
      return tone
    }
    const applyTone = () => {
      const next = detectTone()
      if (next !== tone) { tone = next; overlay.engine.setTone(tone) }
    }
    applyTone()
    overlay.engine.setTone(tone)
    try {
      const toneMo = new MutationObserver(applyTone)
      toneMo.observe(document.documentElement, { attributes: true })
      if (document.body) toneMo.observe(document.body, { attributes: true })
      const toneMq = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)')
      if (toneMq && toneMq.addEventListener) toneMq.addEventListener('change', applyTone)
      ctx.effect(() => () => {
        toneMo.disconnect()
        if (toneMq && toneMq.removeEventListener) toneMq.removeEventListener('change', applyTone)
      }, 'dsh-weather-bg: tone')
    } catch { /* 保留挂载时探测结果 */ }

    // ── 配置装载 + 天气事件 ───────────────────────────────────────────
    const reducedMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
    let currentConfig = null
    let currentWeather = null
    let currentWeatherError = null
    let previewCondition = null

    const applyAll = () => {
      const cfg = currentConfig || {}
      const masterOn = cfg.enabled !== false
      const allowMotion = !reducedMotion || cfg.ignoreReducedMotion === true
      overlay.setEnabled(masterOn && allowMotion)
      // preview 优先；否则按当前天气
      overlay.engine.setPreview(previewCondition)
      if (currentWeather && currentWeather.condition) {
        overlay.engine.setCondition(currentWeather.condition)
      } else if (!previewCondition) {
        overlay.engine.setCondition('unknown')
      }
    }

    const applyConfig = (cfg) => {
      if (!cfg || typeof cfg !== 'object') return
      currentConfig = cfg
      overlay.engine.setOpacity(typeof cfg.opacity === 'number' ? cfg.opacity : 0.45)
      overlay.engine.setIntensity(typeof cfg.intensity === 'number' ? cfg.intensity : 1)
      overlay.setRegion(typeof cfg.region === 'string' ? cfg.region : 'no-left')
      applyAll()
    }
    fetch(API + '/config', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((cfg) => applyConfig(cfg || {}))
      .catch(() => applyConfig({}))

    // ── 事件订阅：枢纽优先（dsh-plugin-kit ≥0.4），缺席回退自有 SSE ────
    const onEvent = (ev) => {
      if (!ev || typeof ev !== 'object') return
      if (ev.kind === 'weather' && ev.weather) {
        currentWeather = ev.weather
        currentWeatherError = null
        applyAll()
      } else if (ev.kind === 'preview' && typeof ev.condition === 'string') {
        // 设置页试演广播（同窗口多实例同步）
        previewCondition = ev.condition
        applyAll()
      } else if (ev.kind === 'error' && typeof ev.error === 'string') {
        currentWeatherError = ev.error
      } else if (ev.kind === 'pending') {
        // 拉取中，保持当前天气
      }
    }
    let liveState = 'connecting'
    let es = null
    const hubOff = PluginKit.connectEvents('dsh-weather-bg', (data) => {
      liveState = 'live'
      onEvent(data)
    }, (s) => { liveState = s })
    if (!hubOff && typeof EventSource !== 'undefined') {
      es = new EventSource(API + '/stream')
      es.onopen = () => { liveState = 'live' }
      es.onerror = () => { liveState = 'connecting' } // EventSource 自动重连
      es.onmessage = (msg) => {
        try { liveState = 'live'; onEvent(JSON.parse(msg.data)) } catch { /* 坏帧忽略 */ }
      }
    }
    ctx.effect(() => () => {
      if (hubOff) try { hubOff() } catch {}
      if (es) try { es.close() } catch {}
    }, 'dsh-weather-bg: events')

    // ── 调试入口 ───────────────────────────────────────────────────────
    window.__dshWeatherBg = {
      applyConfig,
      preview: (c) => { previewCondition = c; applyAll() },
      stats: () => overlay.engine.stats(),
      liveState: () => liveState,
      weather: () => currentWeather,
      weatherError: () => currentWeatherError,
      tone: () => tone,
    }
    ctx.effect(() => () => { try { delete window.__dshWeatherBg } catch {} }, 'dsh-weather-bg: debug api')

    // ── 设置页 ─────────────────────────────────────────────────────────
    slots.inject('settings.section', () => slots.register(
      {
        name: 'settings.section',
        id: '@weibaohui/dsh-weather-bg',
        order: 34,
        label: () => t('nav'),
        locale: LOCALE_NS,
      },
      () => React.createElement(WeatherPanel, { t })
    ))
  },
}
