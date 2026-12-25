/**
 * dsh-weather-bg 离线测试：宿主配置归一化、WMO 代码 → 条件映射、
 * Open-Meteo 响应解析、引擎 PRESETS 完整性。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const Engine = require('../client/engine.js')
const Host = require('../src/index.js')

const { normalizeConfig, DEFAULT_CONFIG, REGIONS, CONDITIONS, wmoToCondition, parseWeather, parseGeocode, validLatLng } = Host.__internals

test('默认配置即合法配置', () => {
  assert.deepEqual(normalizeConfig(null), DEFAULT_CONFIG)
  assert.deepEqual(normalizeConfig(undefined), DEFAULT_CONFIG)
  assert.deepEqual(normalizeConfig('junk'), DEFAULT_CONFIG)
  assert.deepEqual(normalizeConfig({}), DEFAULT_CONFIG)
})

test('opacity/intensity/refreshMins 钳制与取整', () => {
  assert.equal(normalizeConfig({ opacity: 0 }).opacity, 0.05)
  assert.equal(normalizeConfig({ opacity: 2 }).opacity, 1)
  assert.equal(normalizeConfig({ opacity: 'high' }).opacity, DEFAULT_CONFIG.opacity)
  assert.equal(normalizeConfig({ intensity: 99 }).intensity, 2.5)
  assert.equal(normalizeConfig({ intensity: 0 }).intensity, 0.3)
  assert.equal(normalizeConfig({ refreshMins: 1 }).refreshMins, 5)
  assert.equal(normalizeConfig({ refreshMins: 999 }).refreshMins, 60)
  assert.equal(normalizeConfig({ refreshMins: 15 }).refreshMins, 15)
})

test('region/布尔字段只收合法值', () => {
  assert.equal(normalizeConfig({ region: 'fullscreen' }).region, 'fullscreen')
  assert.equal(normalizeConfig({ region: 'weird' }).region, DEFAULT_CONFIG.region)
  assert.equal(normalizeConfig({ enabled: false }).enabled, false)
  assert.equal(normalizeConfig({ enabled: 0 }).enabled, DEFAULT_CONFIG.enabled)
  assert.equal(normalizeConfig({ ignoreReducedMotion: true }).ignoreReducedMotion, true)
  assert.equal(normalizeConfig({ ignoreReducedMotion: 1 }).ignoreReducedMotion, DEFAULT_CONFIG.ignoreReducedMotion)
})

test('location 要求合法经纬度才入库', () => {
  assert.equal(normalizeConfig({ location: null }).location, null)
  assert.equal(normalizeConfig({ location: { name: '北京' } }).location, null, '缺经纬度视为未定位')
  const good = normalizeConfig({ location: { name: '北京', lat: 39.9, lng: 116.4, country: '中国', admin1: '北京市' } })
  assert.deepEqual(good.location, { name: '北京', lat: 39.9, lng: 116.4, country: '中国', admin1: '北京市' })
  // 经纬度越界
  assert.equal(normalizeConfig({ location: { lat: 200, lng: 116 } }).location, null)
  assert.equal(normalizeConfig({ location: { lat: 39.9, lng: 'x' } }).location, null)
})

test('validLatLng 边界', () => {
  assert.equal(validLatLng(0, 0), true)
  assert.equal(validLatLng(90, 180), true)
  assert.equal(validLatLng(-90, -180), true)
  assert.equal(validLatLng(90.1, 0), false)
  assert.equal(validLatLng(0, 180.1), false)
  assert.equal(validLatLng('39', 116), false)
})

// ── WMO 代码 → 条件映射 ────────────────────────────────────────────────

test('WMO 代码日夜分支与默认回退', () => {
  assert.equal(wmoToCondition(0, 1), 'clear-day')
  assert.equal(wmoToCondition(0, 0), 'clear-night')
  assert.equal(wmoToCondition(1, 1), 'partly-cloudy-day')
  assert.equal(wmoToCondition(2, 0), 'partly-cloudy-night')
  assert.equal(wmoToCondition(3, 1), 'overcast')
  assert.equal(wmoToCondition(45, 1), 'fog')
  assert.equal(wmoToCondition(48, 0), 'rime-fog', '48 冻雾 → rime-fog')
})

test('WMO 雨/毛毛雨/暴雨/冻雨分级', () => {
  assert.equal(wmoToCondition(51, 1), 'drizzle')
  assert.equal(wmoToCondition(53, 1), 'drizzle')
  assert.equal(wmoToCondition(55, 1), 'dense-drizzle', '55 密毛毛雨')
  assert.equal(wmoToCondition(56, 1), 'freezing-drizzle', '56 冻毛毛雨')
  assert.equal(wmoToCondition(57, 1), 'freezing-drizzle')
  assert.equal(wmoToCondition(61, 1), 'rain')
  assert.equal(wmoToCondition(63, 1), 'rain')
  assert.equal(wmoToCondition(65, 1), 'heavy-rain')
  assert.equal(wmoToCondition(66, 1), 'freezing-rain', '66 冻雨')
  assert.equal(wmoToCondition(67, 1), 'freezing-rain')
  assert.equal(wmoToCondition(80, 1), 'rain')
  assert.equal(wmoToCondition(81, 1), 'rain')
  assert.equal(wmoToCondition(82, 1), 'heavy-rain')
})

test('WMO 雪/米雪/阵雪分级', () => {
  assert.equal(wmoToCondition(71, 1), 'snow')
  assert.equal(wmoToCondition(73, 1), 'snow')
  assert.equal(wmoToCondition(75, 1), 'heavy-snow')
  assert.equal(wmoToCondition(77, 1), 'snow-grains', '77 米雪')
  assert.equal(wmoToCondition(85, 1), 'snow-shower')
  assert.equal(wmoToCondition(86, 1), 'heavy-snow', '86 密阵雪 → heavy-snow')
})

test('WMO 雷暴与冰雹', () => {
  assert.equal(wmoToCondition(95, 1), 'thunderstorm')
  assert.equal(wmoToCondition(96, 1), 'thunderstorm-hail')
  assert.equal(wmoToCondition(99, 0), 'thunderstorm-hail')
})

test('WMO 未知代码回退 unknown', () => {
  assert.equal(wmoToCondition(-1, 1), 'unknown')
  assert.equal(wmoToCondition(200, 1), 'unknown')
  assert.equal(wmoToCondition('x', 1), 'unknown')
  assert.equal(wmoToCondition(undefined, undefined), 'unknown')
})

// ── Open-Meteo 响应解析 ────────────────────────────────────────────────

test('parseWeather 折算引擎快照', () => {
  const json = {
    current: { weather_code: 63, is_day: 1, temperature_2m: 18.45, relative_humidity_2m: 72, wind_speed_10m: 12.3 },
    daily: { sunrise: ['2026-10-07T06:16'], sunset: ['2026-10-07T17:47'] },
  }
  const w = parseWeather(json, 1700000000000)
  assert.equal(w.condition, 'rain')
  assert.equal(w.weatherCode, 63)
  assert.equal(w.isDay, 1)
  assert.equal(w.temperature, 18.5)
  assert.equal(w.humidity, 72)
  assert.equal(w.windSpeed, 12.3)
  assert.equal(w.sunrise, '2026-10-07T06:16')
  assert.equal(w.sunset, '2026-10-07T17:47')
  assert.equal(w.fetchedAt, 1700000000000)
})

test('parseWeather 字段缺失兜底', () => {
  assert.equal(parseWeather(null), null)
  assert.equal(parseWeather({}), null, '无 current 返回 null')
  const w = parseWeather({ current: { weather_code: 0 } })
  assert.equal(w.condition, 'clear-night', 'is_day 缺失按夜晚')
  assert.equal(w.temperature, null)
  assert.equal(w.sunrise, null)
})

test('parseGeocode 折算候选列表', () => {
  const json = {
    results: [
      { name: '北京', latitude: 39.9075, longitude: 116.39723, country: '中国', admin1: '北京市' },
      { name: '保定', latitude: 38.87, longitude: 115.47, country: '中国', admin1: '河北' },
    ],
  }
  const r = parseGeocode(json, 8)
  assert.equal(r.length, 2)
  assert.deepEqual(r[0], { name: '北京', lat: 39.9075, lng: 116.39723, country: '中国', admin1: '北京市' })
})

test('parseGeocode 过滤坏坐标 + limit 上限', () => {
  const json = {
    results: [
      { name: '好', latitude: 10, longitude: 20 },
      { name: '坏', latitude: 999, longitude: 20 },
      { name: '缺', name_only: true },
    ],
  }
  const r = parseGeocode(json, 8)
  assert.equal(r.length, 1)
  assert.equal(r[0].name, '好')
  assert.equal(parseGeocode({ results: [] }).length, 0)
  assert.equal(parseGeocode(null).length, 0)
})

// ── 引擎 PRESETS 完整性 ────────────────────────────────────────────────

test('每个条件都有 PRESETS 且至少一层粒子', () => {
  for (const c of CONDITIONS) {
    const p = Engine.PRESETS[c]
    assert.ok(p, `missing preset ${c}`)
    assert.ok(Array.isArray(p.layers) && p.layers.length >= 1, `${c} needs layers`)
    assert.ok(p.bg && typeof p.bg.light === 'string' && typeof p.bg.dark === 'string', `${c} bg`)
  }
})

test('引擎 CONDITIONS 与宿主 CONDITIONS 同源', () => {
  assert.deepEqual([...Engine.CONDITIONS].sort(), [...CONDITIONS].sort())
})

test('每个 PRESETS 图层配方字段完整', () => {
  const kinds = ['rain', 'snowflake', 'cloud', 'fog', 'sparkle', 'mote', 'hail', 'dust']
  for (const c of Engine.CONDITIONS) {
    const p = Engine.PRESETS[c]
    for (const layer of p.layers) {
      assert.ok(kinds.includes(layer.kind), `${c} bad kind ${layer.kind}`)
      assert.ok(typeof layer.count === 'number' && layer.count >= 1, `${c} count`)
      assert.ok(Array.isArray(layer.palette) && layer.palette.length >= 1, `${c} palette`)
      assert.ok(Array.isArray(layer.alpha) && layer.alpha[1] >= layer.alpha[0], `${c} alpha range`)
      if (layer.kind === 'rain') {
        assert.ok(Array.isArray(layer.speed) && Array.isArray(layer.len) && typeof layer.angle === 'number', `${c} rain ranges`)
      }
      if (layer.kind === 'snowflake' || layer.kind === 'mote') {
        assert.ok(Array.isArray(layer.speed) && Array.isArray(layer.sway), `${c} ${layer.kind} ranges`)
      }
      if (layer.kind === 'snowflake' || layer.kind === 'sparkle') {
        assert.ok(Array.isArray(layer.size), `${c} ${layer.kind} size`)
      }
      if (layer.kind === 'cloud' || layer.kind === 'fog' || layer.kind === 'dust') {
        assert.ok(Array.isArray(layer.speed), `${c} ${layer.kind} speed`)
      }
    }
  }
})

test('闪电只在雷暴类触发，流星在晴夜/极光触发', () => {
  assert.ok(Engine.PRESETS['thunderstorm'].lightning, 'thunderstorm needs lightning')
  assert.ok(Engine.PRESETS['thunderstorm-hail'].lightning, 'thunderstorm-hail needs lightning')
  assert.ok(Engine.PRESETS['clear-night'].shooting, 'clear-night needs shooting')
  assert.ok(Engine.PRESETS['aurora'].shooting, 'aurora needs shooting')
  for (const c of Engine.CONDITIONS) {
    if (!['thunderstorm', 'thunderstorm-hail'].includes(c)) {
      assert.ok(!Engine.PRESETS[c].lightning, `${c} should not have lightning`)
    }
  }
})

test('晴日有太阳叠加，晴夜有月亮叠加', () => {
  assert.ok(Engine.PRESETS['clear-day'].sun, 'clear-day needs sun')
  assert.ok(Engine.PRESETS['partly-cloudy-day'].sun, 'partly-cloudy-day needs sun')
  assert.ok(Engine.PRESETS['sun-shower'].sun, 'sun-shower needs sun')
  assert.ok(Engine.PRESETS['heat-shimmer'].sun, 'heat-shimmer needs sun')
  assert.ok(Engine.PRESETS['rainbow'].sun, 'rainbow needs sun')
  assert.ok(Engine.PRESETS['clear-night'].moon, 'clear-night needs moon')
  assert.ok(Engine.PRESETS['partly-cloudy-night'].moon, 'partly-cloudy-night needs moon')
})

test('派生叠加层：极光/彩虹/龙卷风/热浪各自挂载', () => {
  assert.ok(Engine.PRESETS['aurora'].aurora, 'aurora needs aurora overlay')
  assert.ok(Engine.PRESETS['rainbow'].rainbow, 'rainbow needs rainbow overlay')
  assert.ok(Engine.PRESETS['tornado'].tornado, 'tornado needs tornado overlay')
  assert.ok(Engine.PRESETS['heat-shimmer'].heat, 'heat-shimmer needs heat overlay')
})

test('32 条件全覆盖（含 12 种派生试演）', () => {
  // 派生/试演：mist/haze/sandstorm/sun-shower/sleet/blizzard/hail/aurora/rainbow/heat-shimmer/tornado/windy
  const derived = ['mist', 'haze', 'sandstorm', 'sun-shower', 'sleet', 'blizzard', 'hail', 'aurora', 'rainbow', 'heat-shimmer', 'tornado', 'windy']
  for (const c of derived) assert.ok(Engine.PRESETS[c], `missing derived ${c}`)
  assert.equal(Engine.CONDITIONS.length, 32, '总条件数 = 32')
})
