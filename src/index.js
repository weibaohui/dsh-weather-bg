'use strict'

/**
 * dsh-weather-bg — Host half
 *
 * 把「所在地」翻译成会话窗上的天气背景：
 *
 *   1. 配置持久化：GET/POST /dsh-weather-bg/api/config，归一后落
 *      storageDomain（域 dsh_weather_bg），多窗口共享；存储不可用降级内存。
 *   2. 地理编码：POST /dsh-weather-bg/api/locate {name} → 调 Open-Meteo
 *      geocoding 返回最多 8 个候选 [{name,lat,lng,country,admin1}]，
 *      用户在设置页选一个写进 config.location。
 *   3. 天气拉取：按 config.refreshMins（默认 10 分钟）周期性调
 *      Open-Meteo current+daily（current=weather_code/is_day/temperature_2m/
 *      relative_humidity_2m/wind_speed_10m；daily=sunrise/sunset），
 *      WMO 代码 + is_day 经 wmoToCondition 映射成 16 种引擎条件之一。
 *   4. 天气广播：天气状况（condition / 温度 / 日夜）变化时经 SSE
 *      （GET /dsh-weather-bg/api/stream）推给客户端浮层换景；新订阅者立即
 *      补一帧当前天气。拉取失败保留上次天气，error 字段随帧下发。
 *
 * Open-Meteo 是官方公开接口（免 key、免注册、CORS 全开、CC-BY 4.0）：
 *   天气：https://api.open-meteo.com/v1/forecast
 *   地理：https://geocoding-api.open-meteo.com/v1/search
 * 全部出站请求挂 AbortController 8s 超时，失败永不拖垮宿主。
 *
 * 路由信任栅栏：新宿主（DSH 0.3.x）由 webServer 的 auth:'required' 准入并传入
 * owner peer，插件只校验 peer（绝不触碰已删除的 connection.requestRejection）；
 * 旧宿主回退 connection.requestRejection（fail-closed 包 try/catch）。拒绝统一
 * 非空 JSON。除可选的 dsh-plugin-kit 事件枢纽外零 npm 运行时依赖。
 */

// 共享事件推送枢纽（@weibaohui/dsh-plugin-kit ≥0.4）：库缺席（未安装）时为
// undefined，广播回退自有 SSE 通道——独立安装不受影响。
let ensureHostHub
try { ({ ensureHostHub } = require('@weibaohui/dsh-plugin-kit')) } catch { /* 库缺席 */ }

const DEFAULT_CONFIG = {
  v: 1,                    // 配置 schema 版本
  enabled: true,
  opacity: 0.45,           // 0.05..1 画布整体透明度——天气背景与对话内容共存的关键旋钮
  intensity: 1,            // 0.3..2.5 粒子数量/尺寸缩放（雨雪更密、云更厚）
  refreshMins: 10,         // 5..60 天气刷新周期（分钟）
  region: 'no-left',       // no-left 除左侧会话栏（默认） | fullscreen 全屏
  location: null,          // {name, lat, lng, country, admin1} —— null 表示未定位，浮层只显浮尘兜底
  ignoreReducedMotion: false,  // true 时无视系统「减弱动态效果」偏好照常播放
}

/** 显示范围合法值（客户端 REGION 同名键）。 */
const REGIONS = ['no-left', 'fullscreen']

/** 引擎条件合法值（客户端 PRESETS 同名键）。32 种：20 种 WMO 映射（含 unknown 兜底）
 *  + 12 种派生/试演（mist/haze/sandstorm/sun-shower/sleet/blizzard/hail/aurora/
 *  rainbow/heat-shimmer/tornado/windy）。 */
const CONDITIONS = [
  'clear-day', 'clear-night',
  'partly-cloudy-day', 'partly-cloudy-night',
  'overcast', 'mist', 'fog', 'rime-fog', 'haze', 'sandstorm',
  'drizzle', 'dense-drizzle', 'freezing-drizzle',
  'rain', 'heavy-rain', 'freezing-rain', 'sun-shower',
  'sleet', 'snow', 'heavy-snow', 'snow-grains', 'snow-shower', 'blizzard',
  'hail', 'thunderstorm', 'thunderstorm-hail',
  'aurora', 'rainbow', 'heat-shimmer', 'tornado', 'windy', 'unknown',
]

const CONFIG_KEY = 'config'
const MAX_BODY_BYTES = 16 * 1024

const WEATHER_TIMEOUT_MS = 8000
const GEOCODE_TIMEOUT_MS = 8000
const WEATHER_URL = 'https://api.open-meteo.com/v1/forecast'
const GEOCODE_URL = 'https://geocoding-api.open-meteo.com/v1/search'

/**
 * WMO 天气代码 → 引擎条件。Open-Meteo 返回的 weather_code 即 WMO 标准代码，
 * is_day（0/1）决定日夜分支。纯函数，离线测试直接断言。
 *
 * 代码表（https://open-meteo.com/en/docs WMO Weather interpretation code）：
 *   0   晴            → clear-day / clear-night
 *   1,2 少云/局部多云  → partly-cloudy-day / partly-cloudy-night
 *   3   阴            → overcast
 *   45  雾            → fog
 *   48  冻雾（沉积雾凇）→ rime-fog
 *   51,53 毛毛雨（轻/中）→ drizzle
 *   55   密毛毛雨      → dense-drizzle
 *   56,57 冻毛毛雨     → freezing-drizzle
 *   61,63 雨（轻/中）   → rain
 *   65   暴雨          → heavy-rain
 *   66,67 冻雨         → freezing-rain
 *   71,73 雪（轻/中）   → snow
 *   75   密雪          → heavy-snow
 *   77   米雪（雪粒）   → snow-grains
 *   80,81 阵雨（轻/中） → rain
 *   82   暴阵雨        → heavy-rain
 *   85   阵雪（轻）     → snow-shower
 *   86   阵雪（密）     → heavy-snow
 *   95   雷暴          → thunderstorm
 *   96,99 雷暴伴冰雹    → thunderstorm-hail
 *
 * 引擎还有 12 种「派生/试演」条件（mist/haze/sandstorm/sun-shower/sleet/
 * blizzard/hail/aurora/rainbow/heat-shimmer/tornado/windy）——Open-Meteo
 * 的 WMO 代码不直接产生这些，但设置页「试演天气」下拉可手动触发，覆盖
 * 更全面的视觉场景。unknown 是兜底。
 */
function wmoToCondition(code, isDay) {
  const day = isDay === 1 || isDay === true
  const c = typeof code === 'number' ? code : -1
  if (c === 0) return day ? 'clear-day' : 'clear-night'
  if (c === 1 || c === 2) return day ? 'partly-cloudy-day' : 'partly-cloudy-night'
  if (c === 3) return 'overcast'
  if (c === 45) return 'fog'
  if (c === 48) return 'rime-fog'
  if (c === 51 || c === 53) return 'drizzle'
  if (c === 55) return 'dense-drizzle'
  if (c === 56 || c === 57) return 'freezing-drizzle'
  if (c === 61 || c === 63) return 'rain'
  if (c === 65) return 'heavy-rain'
  if (c === 66 || c === 67) return 'freezing-rain'
  if (c === 71 || c === 73) return 'snow'
  if (c === 75) return 'heavy-snow'
  if (c === 77) return 'snow-grains'
  if (c === 80 || c === 81) return 'rain'
  if (c === 82) return 'heavy-rain'
  if (c === 85) return 'snow-shower'
  if (c === 86) return 'heavy-snow'
  if (c === 95) return 'thunderstorm'
  if (c === 96 || c === 99) return 'thunderstorm-hail'
  return 'unknown'
}

/** 数值钳制工具。 */
function clamp(v, lo, hi, fallback) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback
  return Math.min(hi, Math.max(lo, v))
}

/** 经纬度合法范围校验。 */
function validLatLng(lat, lng) {
  return typeof lat === 'number' && Number.isFinite(lat) && lat >= -90 && lat <= 90 &&
    typeof lng === 'number' && Number.isFinite(lng) && lng >= -180 && lng <= 180
}

/** 配置校验：宽松合并，坏字段回退默认值。 */
function normalizeConfig(raw) {
  const out = Object.assign({}, DEFAULT_CONFIG)
  if (!raw || typeof raw !== 'object') return out
  if (typeof raw.enabled === 'boolean') out.enabled = raw.enabled
  out.opacity = clamp(raw.opacity, 0.05, 1, out.opacity)
  out.intensity = clamp(raw.intensity, 0.3, 2.5, out.intensity)
  out.refreshMins = Math.round(clamp(raw.refreshMins, 5, 60, out.refreshMins))
  if (typeof raw.region === 'string' && REGIONS.includes(raw.region)) out.region = raw.region
  if (typeof raw.ignoreReducedMotion === 'boolean') out.ignoreReducedMotion = raw.ignoreReducedMotion
  // 位置：要求带合法经纬度；缺经纬度视为未定位
  const loc = raw.location
  if (loc && typeof loc === 'object' && validLatLng(loc.lat, loc.lng)) {
    out.location = {
      name: typeof loc.name === 'string' ? loc.name : '',
      lat: loc.lat,
      lng: loc.lng,
      country: typeof loc.country === 'string' ? loc.country : '',
      admin1: typeof loc.admin1 === 'string' ? loc.admin1 : '',
    }
  }
  return out
}

/**
 * 从 Open-Meteo 当前天气响应折算引擎所需的天气快照。纯函数，离线测试用。
 * 入参是 fetch 拿到的 JSON；任何字段缺失返回兜底 unknown。
 */
function parseWeather(json, fetchedAt) {
  if (!json || typeof json !== 'object') return null
  const cur = json.current && typeof json.current === 'object' ? json.current : null
  if (!cur) return null
  const code = typeof cur.weather_code === 'number' ? cur.weather_code : 0
  const isDay = cur.is_day === 1 ? 1 : 0
  const daily = json.daily && typeof json.daily === 'object' ? json.daily : null
  const sunrise = daily && Array.isArray(daily.sunrise) && daily.sunrise[0] ? daily.sunrise[0] : null
  const sunset = daily && Array.isArray(daily.sunset) && daily.sunset[0] ? daily.sunset[0] : null
  return {
    condition: wmoToCondition(code, isDay),
    weatherCode: code,
    isDay,
    temperature: typeof cur.temperature_2m === 'number' ? Math.round(cur.temperature_2m * 10) / 10 : null,
    humidity: typeof cur.relative_humidity_2m === 'number' ? cur.relative_humidity_2m : null,
    windSpeed: typeof cur.wind_speed_10m === 'number' ? Math.round(cur.wind_speed_10m * 10) / 10 : null,
    sunrise,
    sunset,
    fetchedAt: fetchedAt || Date.now(),
  }
}

/**
 * 从 Open-Meteo geocoding 响应折算候选列表。纯函数，离线测试用。
 * 返回最多 limit 个 [{name, lat, lng, country, admin1}]。
 */
function parseGeocode(json, limit) {
  const n = Math.max(1, Math.min(8, limit || 8))
  if (!json || !Array.isArray(json.results)) return []
  const out = []
  for (const r of json.results) {
    if (!r || !validLatLng(r.latitude, r.longitude)) continue
    out.push({
      name: typeof r.name === 'string' ? r.name : '',
      lat: r.latitude,
      lng: r.longitude,
      country: typeof r.country === 'string' ? r.country : '',
      admin1: typeof r.admin1 === 'string' ? r.admin1 : '',
    })
    if (out.length >= n) break
  }
  return out
}

/** fetch + AbortController 超时；失败抛错（调用方 catch）。Node 22 全局 fetch。 */
function fetchJSON(url, timeoutMs) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timer = ctrl ? setTimeout(() => { try { ctrl.abort() } catch {} }, timeoutMs) : null
  return fetch(url, { signal: ctrl ? ctrl.signal : undefined, headers: { 'Accept': 'application/json' } })
    .then((r) => {
      if (!r.ok) throw new Error('HTTP ' + r.status)
      return r.json()
    })
    .finally(() => { if (timer) clearTimeout(timer) })
}

/** 城市名 → 候选列表（Open-Meteo geocoding，UTF-8 名字自动 URL 编码）。 */
function geocode(name) {
  const q = String(name || '').trim()
  if (q === '') return Promise.resolve([])
  const url = GEOCODE_URL + '?name=' + encodeURIComponent(q) + '&count=8&language=zh&format=json'
  return fetchJSON(url, GEOCODE_TIMEOUT_MS).then((j) => parseGeocode(j, 8))
}

/** 经纬度 → 天气快照（Open-Meteo current+daily）。 */
function fetchWeather(lat, lng) {
  if (!validLatLng(lat, lng)) return Promise.resolve(null)
  const params = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lng),
    current: 'temperature_2m,is_day,weather_code,wind_speed_10m,relative_humidity_2m',
    daily: 'sunrise,sunset',
    timezone: 'auto',
    forecast_days: '1',
  })
  return fetchJSON(WEATHER_URL + '?' + params.toString(), WEATHER_TIMEOUT_MS)
    .then((j) => parseWeather(j, Date.now()))
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) { reject(new Error('body too large')); req.destroy(); return }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

function normalizeAuthStatus(value) {
  const status = Number(value)
  if (!Number.isInteger(status) || status < 400 || status > 599) return 403
  return status
}

function authErrorMessage(status) {
  if (status === 401) return 'unauthorized: connection trust check rejected the request'
  if (status === 503) return 'authentication unavailable: connection trust check failed'
  return 'forbidden: connection trust check rejected the request'
}

function sendAuthError(res, status, error) {
  const safe = normalizeAuthStatus(status)
  const message = typeof error === 'string' && error !== '' ? error : authErrorMessage(safe)
  try {
    res.writeHead(safe, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
    res.end(JSON.stringify({ error: message }))
  } catch { /* 客户端早断：响应写不回去就算了 */ }
}

function resolvePermissionRejection(ctx, req, hasPeerArg, peer, logger) {
  if (hasPeerArg) {
    if (peer === null || typeof peer !== 'object') {
      return { status: 403, error: 'forbidden: authenticated peer required' }
    }
    const principal = peer.principal
    if (principal === null || typeof principal !== 'object' || principal.kind !== 'owner') {
      return { status: 403, error: 'forbidden: owner access required' }
    }
    if (peer.signal !== undefined && peer.signal !== null && peer.signal.aborted === true) {
      return { status: 401, error: 'unauthorized: peer is no longer active' }
    }
    return undefined
  }
  let connection
  try {
    connection = ctx.connection
  } catch (error) {
    try { logger.warn(`connection 服务访问失败，按未认证拒绝: ${error && error.message || error}`) } catch {}
    return { status: 403, error: 'forbidden: connection trust check failed' }
  }
  if (connection === undefined || connection === null) return undefined
  let rejection
  try {
    if (typeof connection.requestRejection !== 'function') {
      // 只有 admit() 的过渡宿主本应经 webServer 传入 peer；没有 peer 就 fail-closed。
      // 两者都没有的更早宿主没有鉴权栅栏，保持放行。
      if (typeof connection.admit === 'function') {
        return { status: 403, error: 'forbidden: authenticated peer required' }
      }
      return undefined
    }
    rejection = connection.requestRejection(req)
  } catch (error) {
    try { logger.warn(`connection trust check 抛错: ${error && error.message || error}`) } catch {}
    return { status: 403, error: 'forbidden: connection trust check failed' }
  }
  if (rejection === undefined || rejection === null) return undefined
  const status = normalizeAuthStatus(rejection)
  return { status, error: authErrorMessage(status) }
}

module.exports = {
  name: 'dsh-weather-bg',
  inject: ['webServer', 'connection', 'storageDomain'],

  // 供离线测试断言；Cordis 忽略多余导出属性。
  __internals: {
    normalizeConfig, DEFAULT_CONFIG, REGIONS, CONDITIONS,
    wmoToCondition, parseWeather, parseGeocode, validLatLng,
    normalizeAuthStatus, resolvePermissionRejection, sendAuthError,
  },

  apply(ctx) {
    const hostLogger = ctx.logger && typeof ctx.logger.warn === 'function' ? ctx.logger : null
    // ── 配置持久化 ───────────────────────────────────────────────────────
    const domainPromise = ctx.storageDomain.open({
      name: 'dsh_weather_bg',
      version: 1,
      // 坏记录挪备份视为缺失，不让整个域打不开（dsh-matrix/fireworks 同款事故）
      invalidRecords: 'backup-and-skip',
      // valueSchema 是 open 时逐条 parse 存量记录的契约：缺了它，表里一旦
      // 有记录整个域就打不开（open 失败 → configTable 永远 null → 保存只
      // 落内存）。形状归一由本文件 normalizeConfig 负责，这里只做透传。
      tables: { config: { valueSchema: { parse: (v) => v } } },
    })
    let configTable = null
    let config = DEFAULT_CONFIG
    domainPromise.then((domain) => {
      configTable = domain.table('config')
      const stored = configTable.get(CONFIG_KEY)
      if (stored && typeof stored === 'object') config = normalizeConfig(stored)
    }).catch(() => { /* 存储不可用时用内存默认配置 */ })
    ctx.effect(() => () => {
      domainPromise.then((domain) => domain.close()).catch(() => {})
    }, 'dsh-weather-bg: storage close')

    // ── SSE 订阅集 ───────────────────────────────────────────────────────
    const subscribers = new Set()
    let seq = 0

    const broadcast = (payload) => {
      // 共享事件枢纽（dsh-plugin-kit ≥0.4）在就优先发布；库缺席回退自有 SSE
      try {
        const hub = ensureHostHub && ensureHostHub(ctx, { webServer: ctx.webServer, connection: ctx.connection })
        if (hub && typeof hub.publish === 'function') hub.publish('dsh-weather-bg', payload)
      } catch { /* 枢纽缺席不影响自有通道 */ }
      if (subscribers.size === 0) return
      seq += 1
      const frame = `id: ${seq}\ndata: ${JSON.stringify(Object.assign({ seq }, payload))}\n\n`
      for (const res of subscribers) {
        try { res.write(frame) } catch { subscribers.delete(res) }
      }
    }

    // ── 天气拉取调度 ─────────────────────────────────────────────────────
    // lastWeather 内存态（不持久化）：新订阅者补帧 + 拉取失败保底都靠它。
    // 拉取成功且 condition / isDay / 温度档变化时才广播，避免每 10 分钟空刷。
    let lastWeather = null
    let lastError = null
    let fetchTimer = null

    const snapshotKey = (w) => w ? (w.condition + '|' + w.isDay + '|' + (w.temperature === null ? '_' : Math.round(w.temperature))) : ''

    const pullWeather = async () => {
      const loc = config && config.location
      if (!loc || !validLatLng(loc.lat, loc.lng)) return  // 未定位，不拉取
      try {
        const w = await fetchWeather(loc.lat, loc.lng)
        if (!w) return
        const prevKey = snapshotKey(lastWeather)
        lastWeather = Object.assign({ locationName: loc.name || loc.admin1 || '' }, w)
        lastError = null
        if (snapshotKey(lastWeather) !== prevKey) {
          broadcast({ kind: 'weather', weather: lastWeather, at: Date.now() })
        }
      } catch (e) {
        // 拉取失败保留上次天气，只广播一次 error（避免每周期刷屏）
        const msg = (e && e.message) || 'weather fetch failed'
        if (lastError !== msg) {
          lastError = msg
          broadcast({ kind: 'error', error: msg, at: Date.now() })
        }
      }
    }

    const reschedule = () => {
      if (fetchTimer) { clearInterval(fetchTimer); fetchTimer = null }
      const mins = config && typeof config.refreshMins === 'number' ? config.refreshMins : DEFAULT_CONFIG.refreshMins
      fetchTimer = setInterval(() => { pullWeather().catch(() => {}) }, Math.max(5, mins) * 60 * 1000)
      // 立即拉一次（定位已设置时）；未定位则等用户在设置页定位
      pullWeather().catch(() => {})
    }

    // 存储域就位后：配置可能含 location，需要据此排程拉取
    domainPromise.then(() => reschedule()).catch(() => {})
    ctx.effect(() => () => {
      if (fetchTimer) { clearInterval(fetchTimer); fetchTimer = null }
    }, 'dsh-weather-bg: weather poller')

    // ── HTTP / SSE 路由 ──────────────────────────────────────────────────
    ctx.effect(() => {
      const disposeRoute = ctx.webServer.register({
        kind: 'prefix',
        path: '/dsh-weather-bg/api',
        // 新宿主（0.3.x）由 webServer 按 auth:'required' 完成准入并传入 owner
        // peer；旧宿主只传 (req, res)，由 resolvePermissionRejection 回退到
        // connection.requestRejection。新宿主路径绝不触碰 connection API。
        auth: 'required',
        handler: async (req, res, ...hostArgs) => {
          const authError = resolvePermissionRejection(
            ctx,
            req,
            hostArgs.length > 0,
            hostArgs[hostArgs.length - 1],
            hostLogger,
          )
          if (authError !== undefined) {
            sendAuthError(res, authError.status, authError.error)
            return
          }
          try {
            const url = new URL(req.url || '/', 'http://dsh.local')
            const apiPath = url.pathname.replace(/\/+$/, '')
            const sendJson = (status, payload) => {
              res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
              res.end(JSON.stringify(payload))
            }

            // GET /dsh-weather-bg/api/stream → SSE 天气直播（变化才推帧）
            if (req.method === 'GET' && apiPath.endsWith('/dsh-weather-bg/api/stream')) {
              res.writeHead(200, {
                'Content-Type': 'text/event-stream; charset=utf-8',
                'Cache-Control': 'no-cache, no-transform',
                Connection: 'keep-alive',
                'X-Accel-Buffering': 'no',
              })
              res.write('retry: 3000\n\n')
              // 新订阅者立即补一帧当前天气，客户端不必等下一次变化
              if (lastWeather) {
                res.write(`id: ${seq}\ndata: ${JSON.stringify({ seq, kind: 'weather', weather: lastWeather, at: Date.now() })}\n\n`)
              } else if (lastError) {
                res.write(`id: ${seq}\ndata: ${JSON.stringify({ seq, kind: 'error', error: lastError, at: Date.now() })}\n\n`)
              } else {
                res.write(`id: ${seq}\ndata: ${JSON.stringify({ seq, kind: 'pending', at: Date.now() })}\n\n`)
              }
              subscribers.add(res)
              const heartbeat = setInterval(() => { try { res.write(': ping\n\n') } catch {} }, 25000)
              req.on('close', () => {
                clearInterval(heartbeat)
                subscribers.delete(res)
              })
              return
            }

            // GET /dsh-weather-bg/api/config → 当前配置
            if (req.method === 'GET' && apiPath.endsWith('/dsh-weather-bg/api/config')) {
              sendJson(200, config)
              return
            }

            // POST /dsh-weather-bg/api/config → 保存配置
            if (req.method === 'POST' && apiPath.endsWith('/dsh-weather-bg/api/config')) {
              const body = await readBody(req, MAX_BODY_BYTES)
              let parsed
              try { parsed = JSON.parse(body) } catch { sendJson(400, { error: 'bad json' }); return }
              const prevLoc = config && config.location
              const prevMins = config && config.refreshMins
              config = normalizeConfig(parsed)
              // 先等存储域就绪再落盘：启动瞬间的保存不能因 configTable 未
              // 就位而漏写；存储不可用时 domainPromise 拒绝 → 降级内存
              try { await domainPromise; if (configTable) await configTable.put(CONFIG_KEY, config) } catch { /* 降级内存 */ }
              // 位置或刷新周期变了 → 重新排程拉取
              const newLoc = config.location
              const locChanged = (prevLoc && newLoc) ? (prevLoc.lat !== newLoc.lat || prevLoc.lng !== newLoc.lng) : (!!prevLoc !== !!newLoc)
              if (locChanged || config.refreshMins !== prevMins) reschedule()
              sendJson(200, config)
              return
            }

            // GET /dsh-weather-bg/api/weather → 当前天气快照（供设置页/调试）
            if (req.method === 'GET' && apiPath.endsWith('/dsh-weather-bg/api/weather')) {
              sendJson(200, { weather: lastWeather, error: lastError, config: { location: config.location, refreshMins: config.refreshMins } })
              return
            }

            // POST /dsh-weather-bg/api/locate {name} → 地理编码候选
            if (req.method === 'POST' && apiPath.endsWith('/dsh-weather-bg/api/locate')) {
              const body = await readBody(req, MAX_BODY_BYTES)
              let parsed = {}
              try { parsed = JSON.parse(body || '{}') } catch { sendJson(400, { error: 'bad json' }); return }
              const name = typeof parsed.name === 'string' ? parsed.name : ''
              if (name.trim() === '') { sendJson(400, { error: 'name required' }); return }
              try {
                const results = await geocode(name)
                sendJson(200, { results })
              } catch (e) {
                sendJson(502, { error: (e && e.message) || 'geocode failed' })
              }
              return
            }

            // POST /dsh-weather-bg/api/test {condition} → 试演某天气（设置页预览）
            if (req.method === 'POST' && apiPath.endsWith('/dsh-weather-bg/api/test')) {
              const body = await readBody(req, MAX_BODY_BYTES)
              let parsed = {}
              try { parsed = JSON.parse(body || '{}') } catch { /* 空体允许 */ }
              const cond = typeof parsed.condition === 'string' && CONDITIONS.includes(parsed.condition)
                ? parsed.condition : 'clear-day'
              broadcast({ kind: 'preview', condition: cond, at: Date.now() })
              sendJson(200, { ok: true, condition: cond })
              return
            }

            sendJson(404, { error: `no route for ${req.method} ${apiPath}` })
          } catch (e) {
            try {
              res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' })
              res.end(JSON.stringify({ error: (e && e.message) || 'internal error' }))
            } catch { /* res 可能已部分写出 */ }
          }
        },
      })
      return () => {
        try { if (typeof disposeRoute === 'function') disposeRoute() } catch {}
        for (const res of subscribers) { try { res.end() } catch {} }
        subscribers.clear()
      }
    }, 'dsh-weather-bg: api')
  },
}
