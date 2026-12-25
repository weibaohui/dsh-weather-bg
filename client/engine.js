'use strict'

/**
 * dsh-weather-bg — 天气背景引擎 v2（Canvas2D，零依赖）
 *
 * 32 种天气条件，每种一套粒子配方 + 叠加层，每颗粒子初始位置/速度/尺寸/相位
 * 都从配方范围随机取——同一天气每次重排都不一样。粒子种类（kind）有限，每个
 * kind 一对 update/draw，渲染追求「形象可爱、细腻逼真」：
 *
 *   snowflake  六瓣晶体雪花（预渲染 sprite + 旋转 + 柔光，6 条主臂带分枝）
 *   sparkle    四芒星（预渲染 sprite，十字尖 + 中心辉 + 闪烁缩放）
 *   cloud      多层蓬松云团（顶部高光 + 底部阴影 + 轻微上下浮动，立体感）
 *   rain       锥形渐变雨条（亮头 + 拖尾）+ 落地涟漪 + 飞溅小水珠
 *   fog        多层水平雾带（不同速度/高度漂移 + 边缘渐隐，体积感）
 *   mote       暖光浮尘（柔光圆点 + 上浮 + 摇摆，发光）
 *   hail       弹跳冰雹（硬实小圆点 + 高光点 + 多次弹跳衰减）
 *   dust       细沙尘（微小琥珀点 + 强水平风移 + 横向条状残影）
 *
 * 叠加层（overlay）：sun（暖光晕 + 旋转锥形光线 + 日盘径向渐变）、moon（月牙 +
 * 柔光晕）、lightning（分支锯齿电弧 + 蓝白辉光 + 余辉 + 全屏暖白闪）、aurora
 * （极光帘幕：竖直波浪渐变带 + 加色混合）、rainbow（七色弧）、tornado（螺旋
 * 漏斗 + 基部沙尘）、heat（底部热浪扭曲波纹）、shooting（流星划过拖尾）。
 *
 * 性能：DPR 封顶 1.5 + 长边 2000，软粒子（snowflake/sparkle/mote）走离屏 sprite
 * 缓存 drawImage（带 glow 烘焙，运行期不 shadowBlur），总粒子封顶 600 保帧率。
 *
 * 纯函数（PRESETS/CONDITIONS）导出供 node 离线测试；createWeatherEngine 仅
 * 浏览器侧被 bundle 内联调用。
 */

/** 引擎条件合法值（与 src/index.js CONDITIONS 同源）。 */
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

/** [lo,hi] 闭区间随机取一个数。 */
function rand(lo, hi) { return lo + Math.random() * (hi - lo) }
/** 数组随机取一个元素。 */
function pick(arr) { return arr[(Math.random() * arr.length) | 0] }

// ── 离屏 sprite 烘焙（带 glow，运行期 drawImage 不再 shadowBlur）─────────

/**
 * 六瓣晶体雪花 sprite：6 条主臂，每条带 2 处对称分枝 + 末端小枝 + 中心亮点。
 * 烘焙时 shadowBlur 出柔光晕；运行期 drawImage 旋转 + 缩放即可。
 */
function buildSnowflakeSprite(color, R) {
  const pad = R * 2.5
  const c = document.createElement('canvas')
  c.width = c.height = pad * 2
  const g = c.getContext('2d')
  if (!g) return null
  g.translate(pad, pad)
  g.strokeStyle = color
  g.fillStyle = '#ffffff'
  g.lineWidth = Math.max(1, R * 0.16)
  g.lineCap = 'round'
  g.lineJoin = 'round'
  g.shadowColor = color
  g.shadowBlur = R * 1.4
  for (let i = 0; i < 6; i++) {
    g.rotate(Math.PI / 3)
    g.beginPath()
    g.moveTo(0, 0); g.lineTo(0, -R)
    // 中段分枝
    g.moveTo(0, -R * 0.55); g.lineTo(R * 0.3, -R * 0.78)
    g.moveTo(0, -R * 0.55); g.lineTo(-R * 0.3, -R * 0.78)
    // 末端小枝
    g.moveTo(0, -R * 0.82); g.lineTo(R * 0.16, -R * 0.95)
    g.moveTo(0, -R * 0.82); g.lineTo(-R * 0.16, -R * 0.95)
    g.stroke()
  }
  // 中心亮点
  g.beginPath(); g.arc(0, 0, R * 0.22, 0, Math.PI * 2); g.fill()
  return c
}

/**
 * 四芒星 sparkle sprite：4 条锥形长尖（十字）+ 中心径向辉光。
 * 烘焙带柔光；运行期 drawImage 缩放 + 闪烁 alpha 即可。
 */
function buildSparkleSprite(color, R) {
  const pad = R * 3
  const c = document.createElement('canvas')
  c.width = c.height = pad * 2
  const g = c.getContext('2d')
  if (!g) return null
  g.translate(pad, pad)
  g.shadowColor = color
  g.shadowBlur = R * 1.2
  const spike = (ang) => {
    g.save(); g.rotate(ang)
    const grad = g.createLinearGradient(0, 0, 0, -R * 2.6)
    grad.addColorStop(0, color)
    grad.addColorStop(1, 'rgba(0,0,0,0)')
    g.fillStyle = grad
    g.beginPath()
    g.moveTo(-R * 0.1, 0); g.lineTo(0, -R * 2.6); g.lineTo(R * 0.1, 0); g.closePath()
    g.fill(); g.restore()
  }
  spike(0); spike(Math.PI / 2); spike(Math.PI); spike(Math.PI * 1.5)
  // 中心辉
  const cg = g.createRadialGradient(0, 0, 0, 0, 0, R * 0.9)
  cg.addColorStop(0, '#ffffff')
  cg.addColorStop(0.4, color)
  cg.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = cg
  g.beginPath(); g.arc(0, 0, R * 0.9, 0, Math.PI * 2); g.fill()
  return c
}

/** 通用柔光圆点 sprite（mote/hail 亮头/dust 用）。 */
function buildSoftSprite(color, glow) {
  const S = 64, r = S / 2
  const c = document.createElement('canvas')
  c.width = c.height = S
  const g = c.getContext('2d')
  if (!g) return null
  const grad = g.createRadialGradient(r, r, 0, r, r, r)
  grad.addColorStop(0, color)
  grad.addColorStop(glow ? 0.3 : 0.55, color)
  grad.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, S, S)
  return c
}

/**
 * 每个条件的粒子配方：bg 背景叠色（亮/暗）、可选叠加层（sun/moon/lightning/
 * aurora/rainbow/tornado/heat/shooting）、layers 粒子层（每层一个 kind + 范围）。
 * count 是基础数，乘以 intensity（封顶保帧率）。
 */
const PRESETS = {
  'clear-day': {
    bg: { light: 'rgba(255,244,205,0.5)', dark: 'rgba(48,38,18,0.5)' },
    sun: { x: 0.82, y: 0.16, r: 56, rays: 14, color: '#ffd86b' },
    layers: [{ kind: 'mote', count: 60, palette: ['#ffd980', '#ffce4a', '#fff3b0'], speed: [0.15, 0.5], size: [1.5, 3.5], sway: [0.3, 0.9], drift: 'up', glow: true, alpha: [0.25, 0.7] }],
  },
  'clear-night': {
    bg: { light: 'rgba(18,26,52,0.5)', dark: 'rgba(5,7,18,0.65)' },
    moon: { x: 0.8, y: 0.16, r: 38 },
    shooting: { interval: [8000, 20000] },
    layers: [{ kind: 'sparkle', count: 140, palette: ['#ffffff', '#dfe8ff', '#fff3b0'], size: [1.2, 3], twinkle: true, alpha: [0.4, 1] }],
  },
  'partly-cloudy-day': {
    bg: { light: 'rgba(214,232,255,0.5)', dark: 'rgba(28,38,58,0.5)' },
    sun: { x: 0.78, y: 0.18, r: 46, rays: 10, color: '#ffd86b' },
    layers: [{ kind: 'cloud', count: 5, palette: ['#ffffff', '#f0f4ff'], shadow: ['#c8d0e0', '#3a4258'], size: [80, 160], speed: [0.15, 0.4], alpha: [0.6, 0.9] }],
  },
  'partly-cloudy-night': {
    bg: { light: 'rgba(18,26,52,0.5)', dark: 'rgba(5,7,18,0.65)' },
    moon: { x: 0.76, y: 0.18, r: 32 },
    layers: [
      { kind: 'sparkle', count: 60, palette: ['#ffffff', '#dfe8ff'], size: [1, 2.5], twinkle: true, alpha: [0.3, 0.85] },
      { kind: 'cloud', count: 4, palette: ['#2a3450', '#1a2238'], shadow: ['#0e1424', '#000000'], size: [80, 140], speed: [0.15, 0.35], alpha: [0.65, 0.9] },
    ],
  },
  'overcast': {
    bg: { light: 'rgba(150,156,168,0.55)', dark: 'rgba(38,42,52,0.55)' },
    layers: [{ kind: 'cloud', count: 13, palette: ['#a8acb8', '#8e929c', '#b8bcc8'], shadow: ['#6a6e78', '#2a2e38'], size: [90, 180], speed: [0.2, 0.5], alpha: [0.55, 0.85] }],
  },
  'mist': {
    bg: { light: 'rgba(220,222,228,0.45)', dark: 'rgba(58,60,68,0.45)' },
    layers: [{ kind: 'fog', count: 5, palette: ['#ffffff', '#e8eaf0'], speed: [0.08, 0.25], alpha: [0.1, 0.25] }],
  },
  'fog': {
    bg: { light: 'rgba(220,222,228,0.55)', dark: 'rgba(58,60,68,0.55)' },
    layers: [{ kind: 'fog', count: 7, palette: ['#ffffff', '#e8eaf0'], speed: [0.1, 0.35], alpha: [0.18, 0.4] }],
  },
  'rime-fog': {
    bg: { light: 'rgba(214,224,236,0.55)', dark: 'rgba(44,52,66,0.55)' },
    layers: [
      { kind: 'fog', count: 6, palette: ['#f0f4ff', '#e0e8f4'], speed: [0.1, 0.3], alpha: [0.18, 0.38] },
      { kind: 'snowflake', count: 30, palette: ['#e8f0ff', '#ffffff'], speed: [0.6, 1.2], size: [4, 8], sway: [0.3, 0.7], alpha: [0.3, 0.6] },
    ],
  },
  'haze': {
    bg: { light: 'rgba(200,180,140,0.4)', dark: 'rgba(50,44,30,0.45)' },
    layers: [{ kind: 'dust', count: 80, palette: ['#c8b890', '#a89870', '#d8c8a0'], speed: [0.3, 0.8], size: [1, 2.5], alpha: [0.1, 0.3], wind: 1 }],
  },
  'sandstorm': {
    bg: { light: 'rgba(180,150,90,0.6)', dark: 'rgba(60,48,24,0.65)' },
    layers: [{ kind: 'dust', count: 320, palette: ['#c8a878', '#a88858', '#d8b890'], speed: [1.5, 3.5], size: [1, 3], alpha: [0.2, 0.5], wind: 4 }],
  },
  'drizzle': {
    bg: { light: 'rgba(150,165,185,0.5)', dark: 'rgba(28,36,50,0.55)' },
    layers: [{ kind: 'rain', count: 90, palette: ['#cfd8e8', '#b0bcd0'], size: [1, 1.4], speed: [3.5, 5], angle: 0.18, len: [8, 16], alpha: [0.3, 0.6], splash: true }],
  },
  'dense-drizzle': {
    bg: { light: 'rgba(140,155,175,0.55)', dark: 'rgba(26,34,48,0.6)' },
    layers: [{ kind: 'rain', count: 160, palette: ['#c8d2e4', '#a8b8d0'], size: [1, 1.5], speed: [4, 6], angle: 0.2, len: [10, 20], alpha: [0.35, 0.65], splash: true }],
  },
  'freezing-drizzle': {
    bg: { light: 'rgba(170,185,205,0.5)', dark: 'rgba(34,42,56,0.55)' },
    layers: [
      { kind: 'rain', count: 100, palette: ['#d0dcef', '#b8c8e0'], size: [1, 1.4], speed: [3.5, 5.5], angle: 0.18, len: [9, 18], alpha: [0.3, 0.6], splash: true },
      { kind: 'snowflake', count: 30, palette: ['#e8f0ff', '#ffffff'], speed: [0.8, 1.6], size: [3, 6], sway: [0.3, 0.7], alpha: [0.4, 0.7] },
    ],
  },
  'rain': {
    bg: { light: 'rgba(120,135,160,0.55)', dark: 'rgba(22,30,46,0.6)' },
    layers: [{ kind: 'rain', count: 220, palette: ['#bcc8de', '#9fb0c8'], size: [1, 1.6], speed: [5, 7.5], angle: 0.22, len: [14, 26], alpha: [0.35, 0.7], splash: true }],
  },
  'heavy-rain': {
    bg: { light: 'rgba(90,100,120,0.6)', dark: 'rgba(16,20,32,0.7)' },
    layers: [{ kind: 'rain', count: 380, palette: ['#a8b6d0', '#8498b8'], size: [1.2, 2], speed: [7, 10], angle: 0.3, len: [20, 36], alpha: [0.4, 0.8], splash: true }],
  },
  'freezing-rain': {
    bg: { light: 'rgba(150,168,188,0.55)', dark: 'rgba(30,38,52,0.6)' },
    layers: [
      { kind: 'rain', count: 160, palette: ['#c8d4ec', '#a8b8d4'], size: [1, 1.5], speed: [4.5, 6.5], angle: 0.2, len: [12, 22], alpha: [0.35, 0.65], splash: true },
      { kind: 'snowflake', count: 50, palette: ['#e8f0ff', '#ffffff'], speed: [0.8, 1.8], size: [3, 7], sway: [0.3, 0.8], alpha: [0.4, 0.7] },
    ],
  },
  'sun-shower': {
    bg: { light: 'rgba(190,205,220,0.5)', dark: 'rgba(36,44,58,0.55)' },
    sun: { x: 0.78, y: 0.16, r: 42, rays: 10, color: '#ffd86b' },
    layers: [{ kind: 'rain', count: 140, palette: ['#c8d4ec', '#a8b8d4'], size: [1, 1.5], speed: [4.5, 6.5], angle: 0.2, len: [12, 22], alpha: [0.3, 0.6], splash: true }],
  },
  'sleet': {
    bg: { light: 'rgba(160,170,185,0.5)', dark: 'rgba(38,44,56,0.55)' },
    layers: [
      { kind: 'rain', count: 130, palette: ['#c0c8d8'], size: [1, 1.4], speed: [4, 6], angle: 0.2, len: [10, 18], alpha: [0.3, 0.55], splash: true },
      { kind: 'snowflake', count: 80, palette: ['#ffffff', '#e8eef8'], speed: [1, 2.2], size: [3, 6], sway: [0.4, 1], alpha: [0.5, 0.85] },
    ],
  },
  'snow': {
    bg: { light: 'rgba(208,218,235,0.55)', dark: 'rgba(32,40,56,0.55)' },
    layers: [{ kind: 'snowflake', count: 110, palette: ['#ffffff', '#eaf0fb', '#dfe7f4'], speed: [0.8, 1.8], size: [4, 9], sway: [0.4, 1.1], alpha: [0.55, 0.95] }],
  },
  'heavy-snow': {
    bg: { light: 'rgba(198,210,228,0.6)', dark: 'rgba(26,32,46,0.6)' },
    layers: [{ kind: 'snowflake', count: 220, palette: ['#ffffff', '#eaf0fb'], size: [6, 13], speed: [1.2, 2.6], sway: [0.5, 1.3], alpha: [0.6, 1] }],
  },
  'snow-grains': {
    bg: { light: 'rgba(212,222,238,0.55)', dark: 'rgba(34,42,58,0.55)' },
    layers: [{ kind: 'snowflake', count: 280, palette: ['#ffffff', '#e8eef8'], speed: [1.5, 3], size: [2, 4], sway: [0.3, 0.8], alpha: [0.5, 0.85] }],
  },
  'snow-shower': {
    bg: { light: 'rgba(204,212,230,0.55)', dark: 'rgba(30,36,50,0.55)' },
    layers: [{ kind: 'snowflake', count: 180, palette: ['#ffffff', '#eaf0fb', '#dce4f0'], speed: [1.5, 3], size: [5, 10], sway: [0.6, 1.5], alpha: [0.55, 0.95] }],
  },
  'blizzard': {
    bg: { light: 'rgba(192,204,222,0.65)', dark: 'rgba(24,30,44,0.65)' },
    layers: [{ kind: 'snowflake', count: 380, palette: ['#ffffff', '#eaf0fb'], size: [4, 9], speed: [2, 4], sway: [0.8, 2], alpha: [0.55, 0.95], wind: 3.5 }],
  },
  'hail': {
    bg: { light: 'rgba(150,160,178,0.55)', dark: 'rgba(32,38,52,0.6)' },
    layers: [{ kind: 'hail', count: 70, palette: ['#e8eef8', '#c8d0e0'], size: [2, 4], speed: [5, 8], alpha: [0.7, 1] }],
  },
  'thunderstorm': {
    bg: { light: 'rgba(58,64,80,0.6)', dark: 'rgba(10,12,22,0.7)' },
    lightning: { interval: [4000, 12000] },
    layers: [{ kind: 'rain', count: 300, palette: ['#9aa8c4', '#7e8eac'], size: [1.2, 1.8], speed: [6.5, 9], angle: 0.28, len: [18, 30], alpha: [0.35, 0.7], splash: true }],
  },
  'thunderstorm-hail': {
    bg: { light: 'rgba(54,60,76,0.6)', dark: 'rgba(8,10,20,0.7)' },
    lightning: { interval: [4000, 11000] },
    layers: [
      { kind: 'rain', count: 240, palette: ['#9aa8c4'], size: [1.2, 1.8], speed: [6.5, 9], angle: 0.28, len: [18, 30], alpha: [0.35, 0.65], splash: true },
      { kind: 'hail', count: 50, palette: ['#e8eef8', '#c8d0e0'], size: [2, 4], speed: [5, 8], alpha: [0.7, 1] },
    ],
  },
  'aurora': {
    bg: { light: 'rgba(8,18,40,0.6)', dark: 'rgba(3,6,18,0.75)' },
    aurora: true,
    shooting: { interval: [12000, 30000] },
    layers: [{ kind: 'sparkle', count: 100, palette: ['#ffffff', '#dfe8ff'], size: [1, 2.5], twinkle: true, alpha: [0.3, 0.85] }],
  },
  'rainbow': {
    bg: { light: 'rgba(200,220,240,0.5)', dark: 'rgba(30,40,58,0.55)' },
    rainbow: true,
    sun: { x: 0.82, y: 0.16, r: 36, rays: 8, color: '#ffd86b' },
    layers: [{ kind: 'sparkle', count: 30, palette: ['#ffffff'], size: [1, 2], twinkle: true, alpha: [0.3, 0.7] }],
  },
  'heat-shimmer': {
    bg: { light: 'rgba(255,225,170,0.5)', dark: 'rgba(40,32,16,0.5)' },
    heat: true,
    sun: { x: 0.5, y: 0.12, r: 52, rays: 12, color: '#ffb84a' },
    layers: [{ kind: 'mote', count: 40, palette: ['#ffd980', '#ffce4a'], speed: [0.1, 0.4], size: [1, 2.5], sway: [0.2, 0.5], drift: 'up', glow: true, alpha: [0.2, 0.5] }],
  },
  'tornado': {
    bg: { light: 'rgba(120,110,90,0.6)', dark: 'rgba(30,26,18,0.7)' },
    tornado: true,
    layers: [{ kind: 'dust', count: 120, palette: ['#a89870', '#88806848', '#c8b890'], speed: [0.5, 1.5], size: [1, 2.5], alpha: [0.2, 0.45], wind: 0 }],
  },
  'windy': {
    bg: { light: 'rgba(180,190,205,0.45)', dark: 'rgba(34,40,52,0.5)' },
    layers: [{ kind: 'dust', count: 60, palette: ['#c8d0dc', '#a8b0c0'], speed: [2, 4], size: [1, 2], alpha: [0.15, 0.35], wind: 5 }],
  },
  'unknown': {
    bg: { light: 'rgba(120,124,136,0.4)', dark: 'rgba(28,30,38,0.45)' },
    layers: [{ kind: 'mote', count: 40, palette: ['#a0a8b8', '#8a92a4', '#c0c8d8'], speed: [0.1, 0.4], size: [1, 2.5], sway: [0.2, 0.6], drift: 'up', glow: false, alpha: [0.15, 0.4] }],
  },
}

/** 给定图层配方 + 画布尺寸，按 kind 生成一颗随机化粒子。 */
function spawnParticle(layer, W, H) {
  const k = layer.kind
  const color = pick(layer.palette)
  const shadowColor = layer.shadow ? pick(layer.shadow) : null
  const alpha = rand(layer.alpha ? layer.alpha[0] : 0.5, layer.alpha ? layer.alpha[1] : 0.8)
  const wind = typeof layer.wind === 'number' ? layer.wind : 0
  if (k === 'rain') {
    const speed = rand(layer.speed[0], layer.speed[1])
    const angle = typeof layer.angle === 'number' ? layer.angle : 0.22
    const len = rand(layer.len[0], layer.len[1])
    const size = rand(layer.size[0], layer.size[1])
    return { kind: k, x: Math.random() * (W + 200) - 100, y: Math.random() * H, vx: speed * Math.sin(angle) + wind, vy: speed * Math.cos(angle), len, size, color, headColor: '#eef4ff', alpha, splash: !!layer.splash }
  }
  if (k === 'snowflake') {
    const size = rand(layer.size[0], layer.size[1])
    const speed = rand(layer.speed[0], layer.speed[1])
    return { kind: k, x: Math.random() * W, y: Math.random() * H, vx: wind, vy: speed, size, color, alpha, rot: Math.random() * Math.PI * 2, rotSpeed: rand(-0.5, 0.5), phase: Math.random() * Math.PI * 2, swayAmp: rand(layer.sway[0], layer.sway[1]), swaySpeed: rand(0.4, 1.2) }
  }
  if (k === 'cloud') {
    const size = rand(layer.size[0], layer.size[1])
    const speed = rand(layer.speed[0], layer.speed[1])
    const puffs = []
    const n = 4 + ((Math.random() * 4) | 0)
    for (let i = 0; i < n; i++) puffs.push({ dx: rand(-size * 0.55, size * 0.55), dy: rand(-size * 0.22, size * 0.22), r: rand(size * 0.38, size * 0.6) })
    return { kind: k, x: Math.random() * W, y: rand(H * 0.05, H * 0.5), size, speed, puffs, color, shadowColor, alpha, bob: 0, bobPhase: Math.random() * Math.PI * 2 }
  }
  if (k === 'fog') {
    const speed = rand(layer.speed[0], layer.speed[1])
    const h = rand(H * 0.12, H * 0.3)
    return { kind: k, x: Math.random() * W, y: rand(H * 0.15, H * 0.9), w: rand(W * 0.7, W * 1.3), h, speed, color, alpha }
  }
  if (k === 'sparkle') {
    const size = rand(layer.size[0], layer.size[1])
    return { kind: k, x: Math.random() * W, y: Math.random() * H * 0.9, size, color, alpha, baseAlpha: alpha, phase: Math.random() * Math.PI * 2, twinkleSpeed: rand(0.4, 2), twinkle: layer.twinkle }
  }
  if (k === 'mote') {
    const size = rand(layer.size[0], layer.size[1])
    const speed = rand(layer.speed[0], layer.speed[1])
    return { kind: k, x: Math.random() * W, y: Math.random() * H, vx: 0, vy: speed, size, color, alpha, phase: Math.random() * Math.PI * 2, swayAmp: rand(layer.sway[0], layer.sway[1]), swaySpeed: rand(0.3, 0.9), drift: layer.drift || 'up', glow: layer.glow !== false }
  }
  if (k === 'hail') {
    const size = rand(layer.size[0], layer.size[1])
    const speed = rand(layer.speed[0], layer.speed[1])
    return { kind: k, x: Math.random() * W, y: Math.random() * -H, vx: rand(-0.4, 0.4), vy: speed, size, color, alpha, bounced: 0 }
  }
  if (k === 'dust') {
    const size = rand(layer.size[0], layer.size[1])
    const speed = rand(layer.speed[0], layer.speed[1])
    return { kind: k, x: Math.random() * W, y: Math.random() * H, vx: speed * wind, vy: rand(-0.2, 0.2), size, color, alpha, phase: Math.random() * Math.PI * 2 }
  }
  return null
}

/** 天气画布引擎。 */
function createWeatherEngine(canvas, _opts) {
  const ctx = canvas.getContext('2d', { alpha: true })
  let preset = PRESETS['unknown']
  let condition = 'unknown'
  let tone = 'dark'
  let intensity = 1
  let opacity = 0.45
  let enabled = true
  let preview = null

  let W = 0, H = 0, DPR = 1
  let particles = []
  let effects = []
  let spriteCache = new Map()  // color → sprite
  let flakeSpriteCache = new Map()  // color → snowflake sprite (size R=12)
  let sparkleSpriteCache = new Map()  // color → sparkle sprite (size R=4)
  let lightning = null
  let lightningDue = 0
  let shootingDue = 0
  let lastT = 0
  let raf = null
  let fpsAcc = 0, fpsN = 0, fps = 0, frameMs = 0
  let elapsed = 0  // 累计秒数，用于叠加层动画

  // ── 尺寸（DPR 封顶 1.5，长边 2000）───────────────────────────────────
  const resize = () => {
    const r = canvas.getBoundingClientRect()
    const w = Math.max(1, Math.round(r.width))
    const h = Math.max(1, Math.round(r.height))
    DPR = Math.min(1.5, window.devicePixelRatio || 1)
    const cap = 2000
    const longSide = Math.max(w, h) * DPR
    const scaleDown = longSide > cap ? cap / longSide : 1
    canvas.width = Math.round(w * DPR * scaleDown)
    canvas.height = Math.round(h * DPR * scaleDown)
    W = w; H = h
    ctx.setTransform(DPR * scaleDown, 0, 0, DPR * scaleDown, 0, 0)
    rebuild()
  }

  /** 按 condition/intensity 重建粒子池。每次天气切换都重新随机化。 */
  const rebuild = () => {
    particles = []; effects = []
    const active = preview || condition
    preset = PRESETS[active] || PRESETS['unknown']
    const total = preset.layers.reduce((s, l) => s + l.count, 0) * intensity
    const cap = 600   // 总粒子上限保帧率
    const scale = total > cap ? cap / total : 1
    for (const layer of preset.layers) {
      const n = Math.max(1, Math.round(layer.count * intensity * scale))
      for (let i = 0; i < n; i++) {
        const p = spawnParticle(layer, W, H)
        if (p) particles.push(p)
      }
      // 预热 sprite 缓存
      const needsSprite = layer.kind === 'mote' || layer.kind === 'dust'
      const needsFlake = layer.kind === 'snowflake'
      const needsSparkle = layer.kind === 'sparkle'
      for (const c of layer.palette) {
        if (needsSprite && !spriteCache.has(c)) { const s = buildSoftSprite(c, layer.glow !== false); if (s) spriteCache.set(c, s) }
        if (needsFlake && !flakeSpriteCache.has(c)) { const s = buildSnowflakeSprite(c, 12); if (s) flakeSpriteCache.set(c, s) }
        if (needsSparkle && !sparkleSpriteCache.has(c)) { const s = buildSparkleSprite(c, 4); if (s) sparkleSpriteCache.set(c, s) }
      }
    }
    const now = performance.now()
    if (preset.lightning) lightningDue = now + rand(preset.lightning.interval[0], preset.lightning.interval[1])
    else { lightning = null; lightningDue = Infinity }
    if (preset.shooting) shootingDue = now + rand(preset.shooting.interval[0], preset.shooting.interval[1])
    else shootingDue = Infinity
  }

  // ── 粒子 update ─────────────────────────────────────────────────────
  const updateParticle = (p, dt) => {
    if (p.kind === 'rain') {
      p.x += p.vx * dt * 60; p.y += p.vy * dt * 60
      if (p.y - p.len > H) {
        if (p.splash && Math.random() < 0.55) {
          effects.push({ kind: 'splash', x: p.x, y: H - 1, r: 0, maxR: rand(3, 8), life: 0, maxLife: 0.4, droplets: 2 + ((Math.random() * 2) | 0) })
        }
        p.y = -p.len - Math.random() * 40
        p.x = Math.random() * (W + 200) - 100
      }
    } else if (p.kind === 'snowflake') {
      p.phase += p.swaySpeed * dt
      p.rot += p.rotSpeed * dt
      p.x += Math.cos(p.phase) * p.swayAmp * dt * 30 + p.vx * dt * 60
      p.y += p.vy * dt * 60
      if (p.y - p.size > H) { p.y = -p.size; p.x = Math.random() * W }
      if (p.x < -p.size * 2) p.x = W + p.size
      else if (p.x > W + p.size * 2) p.x = -p.size
    } else if (p.kind === 'cloud') {
      p.x += p.speed * dt * 60
      p.bobPhase += dt * 0.8
      p.bob = Math.sin(p.bobPhase) * p.size * 0.04
      if (p.x - p.size > W) { p.x = -p.size; p.y = rand(H * 0.05, H * 0.5) }
    } else if (p.kind === 'fog') {
      p.x += p.speed * dt * 60
      if (p.x > W) p.x = -p.w
    } else if (p.kind === 'sparkle') {
      if (p.twinkle) p.phase += p.twinkleSpeed * dt
    } else if (p.kind === 'mote') {
      p.phase += p.swaySpeed * dt
      p.x += Math.cos(p.phase) * p.swayAmp * dt * 30
      const dir = p.drift === 'up' ? -1 : 1
      p.y += p.vy * dir * dt * 60
      if (p.drift === 'up' && p.y + p.size < 0) { p.y = H + p.size; p.x = Math.random() * W }
      if (p.x < -p.size) p.x = W + p.size; else if (p.x > W + p.size) p.x = -p.size
    } else if (p.kind === 'hail') {
      p.x += p.vx * dt * 60; p.y += p.vy * dt * 60
      if (p.y > H) {
        if (p.bounced < 2) { p.vy = -p.vy * 0.45; p.y = H - 1; p.bounced++; effects.push({ kind: 'splash', x: p.x, y: H - 1, r: 0, maxR: p.size * 2, life: 0, maxLife: 0.25, droplets: 0 }) }
        else { p.y = -p.size; p.x = Math.random() * W; p.vy = rand(5, 8); p.bounced = 0 }
      }
    } else if (p.kind === 'dust') {
      p.x += p.vx * dt * 60; p.y += p.vy * dt * 60 + Math.sin(p.phase + elapsed) * 0.3
      if (p.x > W + 20) p.x = -20
      else if (p.x < -20) p.x = W + 20
      if (p.y < -5) p.y = H + 5; else if (p.y > H + 5) p.y = -5
    }
  }

  // ── 粒子 draw ───────────────────────────────────────────────────────
  const drawParticle = (p) => {
    if (p.kind === 'rain') {
      const a = p.alpha * opacity
      const inv = 1 / (Math.hypot(p.vx, p.vy) || 1)
      const tx = p.x - p.vx * inv * p.len
      const ty = p.y - p.vy * inv * p.len
      // 拖尾（半透明）
      ctx.globalAlpha = a * 0.55
      ctx.strokeStyle = p.color; ctx.lineWidth = p.size; ctx.lineCap = 'round'
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(tx, ty); ctx.stroke()
      // 亮头
      ctx.globalAlpha = a; ctx.fillStyle = p.headColor
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size * 0.85, 0, Math.PI * 2); ctx.fill()
    } else if (p.kind === 'snowflake') {
      const sprite = flakeSpriteCache.get(p.color)
      const s = p.size * 1.7
      ctx.globalAlpha = p.alpha * opacity
      if (sprite) {
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot)
        ctx.drawImage(sprite, -s, -s, s * 2, s * 2); ctx.restore()
      } else { ctx.globalAlpha = p.alpha * opacity; ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(p.x, p.y, p.size * 0.5, 0, Math.PI * 2); ctx.fill() }
    } else if (p.kind === 'sparkle') {
      let a = p.alpha
      if (p.twinkle) a = p.baseAlpha * (0.4 + 0.6 * (0.5 + 0.5 * Math.sin(p.phase)))
      a *= opacity
      if (a <= 0.01) return
      const sprite = sparkleSpriteCache.get(p.color)
      const s = p.size * 3
      if (sprite) { ctx.globalAlpha = a; ctx.drawImage(sprite, p.x - s, p.y - s, s * 2, s * 2) }
      else { ctx.globalAlpha = a; ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill() }
    } else if (p.kind === 'mote' || p.kind === 'dust') {
      const a = p.alpha * opacity
      if (a <= 0.01) return
      const sprite = spriteCache.get(p.color)
      const s = p.size * 2.2
      if (sprite) { ctx.globalAlpha = a; ctx.drawImage(sprite, p.x - s, p.y - s, s * 2, s * 2) }
      else { ctx.globalAlpha = a; ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill() }
    } else if (p.kind === 'hail') {
      ctx.globalAlpha = p.alpha * opacity
      // 主体
      ctx.fillStyle = p.color
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill()
      // 高光点
      ctx.globalAlpha = p.alpha * opacity * 0.9
      ctx.fillStyle = '#ffffff'
      ctx.beginPath(); ctx.arc(p.x - p.size * 0.3, p.y - p.size * 0.3, p.size * 0.35, 0, Math.PI * 2); ctx.fill()
    } else if (p.kind === 'cloud') {
      ctx.globalAlpha = p.alpha * opacity * 0.95
      // 阴影层（底部偏移）
      if (p.shadowColor) {
        ctx.fillStyle = p.shadowColor
        for (const puff of p.puffs) {
          const cx = p.x + puff.dx, cy = p.y + puff.dy + p.bob + puff.r * 0.35
          ctx.beginPath(); ctx.arc(cx, cy, puff.r, 0, Math.PI * 2); ctx.fill()
        }
      }
      // 主体（径向渐变，顶部高光）
      for (const puff of p.puffs) {
        const cx = p.x + puff.dx, cy = p.y + puff.dy + p.bob
        const grad = ctx.createRadialGradient(cx, cy - puff.r * 0.35, 0, cx, cy, puff.r)
        grad.addColorStop(0, p.color)
        grad.addColorStop(1, 'rgba(0,0,0,0)')
        ctx.fillStyle = grad
        ctx.beginPath(); ctx.arc(cx, cy, puff.r, 0, Math.PI * 2); ctx.fill()
      }
    } else if (p.kind === 'fog') {
      const grad = ctx.createLinearGradient(p.x, 0, p.x + p.w, 0)
      grad.addColorStop(0, 'rgba(0,0,0,0)')
      grad.addColorStop(0.5, p.color)
      grad.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.globalAlpha = p.alpha * opacity
      ctx.fillStyle = grad
      ctx.fillRect(p.x, p.y - p.h / 2, p.w, p.h)
    }
  }

  // ── 叠加层：太阳 / 月亮 / 闪电 / 极光 / 彩虹 / 龙卷风 / 热浪 / 流星 ──
  const drawSun = () => {
    const s = preset.sun; if (!s) return
    const cx = W * s.x, cy = H * s.y, r = s.r
    // 大暖光晕
    const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, r * 4)
    glow.addColorStop(0, 'rgba(255,216,107,0.45)')
    glow.addColorStop(0.3, 'rgba(255,180,80,0.22)')
    glow.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.globalAlpha = opacity * 0.7; ctx.fillStyle = glow
    ctx.fillRect(cx - r * 4, cy - r * 4, r * 8, r * 8)
    // 旋转锥形光线
    ctx.globalAlpha = opacity * 0.35
    for (let i = 0; i < s.rays; i++) {
      const a = elapsed * 0.15 + (i / s.rays) * Math.PI * 2
      const rl = r * (1.6 + 0.35 * Math.sin(elapsed * 1.2 + i * 1.7))
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(a)
      const rg = ctx.createLinearGradient(0, 0, 0, -rl)
      rg.addColorStop(0, 'rgba(255,216,107,0.7)'); rg.addColorStop(1, 'rgba(255,216,107,0)')
      ctx.fillStyle = rg
      ctx.beginPath(); ctx.moveTo(-r * 0.09, 0); ctx.lineTo(0, -rl); ctx.lineTo(r * 0.09, 0); ctx.closePath(); ctx.fill()
      ctx.restore()
    }
    // 日盘（白炽中心 → 暖黄 → 橙边）
    const disk = ctx.createRadialGradient(cx, cy, 0, cx, cy, r * 0.85)
    disk.addColorStop(0, '#fffceb'); disk.addColorStop(0.4, '#ffe89a'); disk.addColorStop(0.8, '#ffce4a'); disk.addColorStop(1, 'rgba(255,180,80,0.85)')
    ctx.globalAlpha = opacity * 0.92; ctx.fillStyle = disk
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.85, 0, Math.PI * 2); ctx.fill()
  }

  const drawMoon = () => {
    const m = preset.moon; if (!m) return
    const cx = W * m.x, cy = H * m.y, r = m.r
    // 光晕
    const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, r * 3)
    glow.addColorStop(0, 'rgba(220,230,255,0.35)'); glow.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.globalAlpha = opacity * 0.6; ctx.fillStyle = glow
    ctx.fillRect(cx - r * 3, cy - r * 3, r * 6, r * 6)
    // 月牙（evenodd 路径：外圆 + 偏移内圆，挖出新月形，不动背景叠色）
    ctx.globalAlpha = opacity * 0.95; ctx.fillStyle = '#f4f6ff'
    ctx.beginPath()
    ctx.arc(cx, cy, r, 0, Math.PI * 2)
    ctx.arc(cx + r * 0.42, cy - r * 0.12, r * 0.92, 0, Math.PI * 2)
    ctx.fill('evenodd')
  }

  const spawnLightning = () => {
    const startX = rand(W * 0.2, W * 0.8)
    const segs = []; let x = startX, y = 0
    const endY = H * rand(0.45, 0.7)
    while (y < endY) { const nx = x + rand(-32, 32), ny = y + rand(22, 52); segs.push([nx, ny]); x = nx; y = ny }
    const branches = []
    const nb = 2 + ((Math.random() * 2) | 0)
    for (let b = 0; b < nb; b++) {
      const bi = (Math.random() * segs.length) | 0
      if (!segs[bi]) continue
      let bx = segs[bi][0], by = segs[bi][1]; const bsegs = []
      const bendY = by + rand(30, 90)
      while (by < bendY) { const nx = bx + rand(-26, 26), ny = by + rand(15, 35); bsegs.push([nx, ny]); bx = nx; by = ny }
      branches.push({ from: [segs[bi][0], segs[bi][1]], segs: bsegs })
    }
    return { startX, segs, branches, life: 0, maxLife: 0.4 }
  }

  const updateLightning = (dt, now) => {
    if (!preset.lightning) { lightning = null; return }
    if (lightning) { lightning.life += dt; if (lightning.life >= lightning.maxLife) lightning = null }
    if (now >= lightningDue) {
      lightning = { bolts: [spawnLightning()], life: 0, maxLife: 0.4 }
      if (Math.random() < 0.35) lightning.bolts.push(spawnLightning())
      lightningDue = now + rand(preset.lightning.interval[0], preset.lightning.interval[1])
    }
  }

  const drawLightning = () => {
    if (!lightning) return
    const t = lightning.life / lightning.maxLife
    // 全屏暖白闪（起 0.5 → 0）
    const flashA = (0.5 * (1 - t) + 0.08) * opacity
    ctx.globalAlpha = flashA; ctx.fillStyle = '#eaf0ff'
    ctx.fillRect(0, 0, W, H)
    // 锯齿电弧（白核 + 蓝辉，余辉随 t 衰减）
    ctx.globalAlpha = (1 - t) * opacity
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.5
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'
    ctx.shadowColor = '#bcd0ff'; ctx.shadowBlur = 18
    for (const bolt of lightning.bolts) {
      ctx.beginPath(); ctx.moveTo(bolt.startX, 0)
      for (const [x, y] of bolt.segs) ctx.lineTo(x, y); ctx.stroke()
      for (const br of bolt.branches) {
        ctx.beginPath(); ctx.moveTo(br.from[0], br.from[1])
        for (const [x, y] of br.segs) ctx.lineTo(x, y)
        ctx.lineWidth = 1.5; ctx.stroke(); ctx.lineWidth = 2.5
      }
    }
    ctx.shadowBlur = 0
  }

  const updateShooting = (now) => {
    if (!preset.shooting) { shootingDue = Infinity; return }
    if (now >= shootingDue) {
      const fromLeft = Math.random() < 0.5
      const sx = fromLeft ? rand(-50, W * 0.3) : rand(W * 0.7, W + 50)
      const sy = rand(0, H * 0.4)
      effects.push({ kind: 'shooting', x: sx, y: sy, vx: (fromLeft ? 1 : -1) * rand(400, 700), vy: rand(150, 300), life: 0, maxLife: 0.6 })
      shootingDue = now + rand(preset.shooting.interval[0], preset.shooting.interval[1])
    }
  }

  const drawAurora = () => {
    if (!preset.aurora) return
    const bands = [
      { x: 0.25, c1: 'rgba(80,255,160,0.4)', c2: 'rgba(80,255,160,0)' },
      { x: 0.5, c1: 'rgba(100,200,255,0.32)', c2: 'rgba(100,200,255,0)' },
      { x: 0.72, c1: 'rgba(255,120,200,0.28)', c2: 'rgba(255,120,200,0)' },
    ]
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    for (const b of bands) {
      const baseX = W * b.x
      const grad = ctx.createLinearGradient(0, 0, 0, H)
      grad.addColorStop(0, b.c2)
      grad.addColorStop(0.3, b.c1)
      grad.addColorStop(0.7, b.c1)
      grad.addColorStop(1, b.c2)
      ctx.globalAlpha = opacity * 0.8; ctx.fillStyle = grad
      ctx.beginPath()
      const w = 100
      ctx.moveTo(baseX - w + Math.sin(elapsed * 0.6 + b.x * 10) * 60, H)
      for (let y = H; y >= 0; y -= 16) {
        const wave = Math.sin(y * 0.012 + elapsed * 0.8 + b.x * 10) * 70
        ctx.lineTo(baseX - w + wave, y)
      }
      for (let y = 0; y <= H; y += 16) {
        const wave = Math.sin(y * 0.012 + elapsed * 0.8 + b.x * 10) * 70
        ctx.lineTo(baseX + w + wave, y)
      }
      ctx.closePath(); ctx.fill()
    }
    ctx.restore()
  }

  const drawRainbow = () => {
    if (!preset.rainbow) return
    const cx = W * 0.5, cy = H * 1.1, R = H * 0.85
    const colors = ['#ff5a5a', '#ff9a3c', '#ffd84a', '#5cd670', '#4d9aff', '#7a5cff', '#c455ff']
    ctx.globalAlpha = opacity * 0.42
    const bandW = R * 0.045
    for (let i = 0; i < colors.length; i++) {
      ctx.strokeStyle = colors[i]; ctx.lineWidth = bandW
      ctx.beginPath(); ctx.arc(cx, cy, R - i * bandW, Math.PI, Math.PI * 2); ctx.stroke()
    }
  }

  const drawTornado = () => {
    if (!preset.tornado) return
    const cx = W * 0.5, topW = W * 0.06, botW = W * 0.28
    ctx.globalAlpha = opacity * 0.55
    ctx.strokeStyle = '#8a7a58'; ctx.lineWidth = 1.5
    // 螺旋漏斗：从顶到底，宽度线性增大，角度旋转
    const turns = 9
    const points = 90
    ctx.beginPath()
    for (let i = 0; i <= points; i++) {
      const t = i / points
      const y = t * H * 0.95 + H * 0.02
      const halfW = topW + (botW - topW) * t
      const ang = t * turns * Math.PI * 2 + elapsed * 4
      const x = cx + Math.cos(ang) * halfW
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y)
    }
    ctx.stroke()
    // 第二条反向螺旋（双螺旋更立体）
    ctx.beginPath()
    for (let i = 0; i <= points; i++) {
      const t = i / points
      const y = t * H * 0.95 + H * 0.02
      const halfW = topW + (botW - topW) * t
      const ang = t * turns * Math.PI * 2 + elapsed * 4 + Math.PI
      const x = cx + Math.cos(ang) * halfW
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y)
    }
    ctx.stroke()
    // 基部沙尘云
    ctx.globalAlpha = opacity * 0.4
    const bg = ctx.createRadialGradient(cx, H * 0.95, 0, cx, H * 0.95, botW * 1.4)
    bg.addColorStop(0, '#a89870'); bg.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = bg
    ctx.beginPath(); ctx.ellipse(cx, H * 0.95, botW * 1.4, botW * 0.5, 0, 0, Math.PI * 2); ctx.fill()
  }

  const drawHeat = () => {
    if (!preset.heat) return
    ctx.globalAlpha = opacity * 0.3
    ctx.strokeStyle = 'rgba(255,200,120,0.6)'; ctx.lineWidth = 1
    for (let band = 0; band < 6; band++) {
      const y0 = H * (0.62 + band * 0.06)
      ctx.beginPath()
      for (let x = 0; x <= W; x += 8) {
        const y = y0 + Math.sin(x * 0.018 + elapsed * 2.5 + band * 0.7) * (2 + band * 0.5)
        if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y)
      }
      ctx.stroke()
    }
  }

  const drawEffects = (dt) => {
    for (let i = effects.length - 1; i >= 0; i--) {
      const e = effects[i]; e.life += dt
      if (e.life >= e.maxLife) { effects.splice(i, 1); continue }
      if (e.kind === 'splash') {
        const t = e.life / e.maxLife
        // 涟漪环
        ctx.globalAlpha = (1 - t) * 0.45 * opacity
        ctx.strokeStyle = '#d0d8e8'; ctx.lineWidth = 1
        ctx.beginPath(); ctx.arc(e.x, e.y, e.r + t * e.maxR, 0, Math.PI * 2); ctx.stroke()
        // 飞溅小水珠（向上散开）
        if (e.droplets > 0) {
          ctx.globalAlpha = (1 - t) * 0.6 * opacity
          ctx.fillStyle = '#cfd8e8'
          for (let d = 0; d < e.droplets; d++) {
            const ang = -Math.PI / 2 + (d - (e.droplets - 1) / 2) * 0.5
            const dist = e.maxR * (0.5 + t * 1.2)
            const dx = e.x + Math.cos(ang) * dist
            const dy = e.y + Math.sin(ang) * dist + t * t * 8
            ctx.beginPath(); ctx.arc(dx, dy, 1.2 * (1 - t), 0, Math.PI * 2); ctx.fill()
          }
        }
      } else if (e.kind === 'shooting') {
        e.x += e.vx * dt; e.y += e.vy * dt
        const t = e.life / e.maxLife
        ctx.globalAlpha = (1 - t) * opacity
        const tailX = e.x - e.vx * 0.06, tailY = e.y - e.vy * 0.06
        const grad = ctx.createLinearGradient(tailX, tailY, e.x, e.y)
        grad.addColorStop(0, 'rgba(255,255,255,0)'); grad.addColorStop(1, '#ffffff')
        ctx.strokeStyle = grad; ctx.lineWidth = 2; ctx.lineCap = 'round'
        ctx.beginPath(); ctx.moveTo(tailX, tailY); ctx.lineTo(e.x, e.y); ctx.stroke()
      }
    }
  }

  // ── 主循环 ───────────────────────────────────────────────────────────
  const frame = (now) => {
    if (!enabled) { raf = null; return }
    const dt = lastT === 0 ? 0.016 : Math.min(0.05, (now - lastT) / 1000)
    lastT = now; elapsed += dt
    frameMs = dt * 1000
    fpsAcc += 1 / Math.max(dt, 0.001); fpsN += 1
    if (fpsN >= 20) { fps = Math.round(fpsAcc / fpsN); fpsAcc = 0; fpsN = 0 }

    // 清屏 + 背景叠色
    ctx.clearRect(0, 0, W, H)
    const bg = preset.bg ? (tone === 'light' ? preset.bg.light : preset.bg.dark) : null
    if (bg) { ctx.globalAlpha = 1; ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H) }

    // 叠加层（先画静态大背景：极光/彩虹/龙卷风/热浪 在粒子之前）
    drawAurora(); drawRainbow(); drawTornado(); drawHeat()
    // 太阳/月亮（在粒子之前，让粒子飘在其上）
    drawSun(); drawMoon()

    // 粒子
    for (const p of particles) { updateParticle(p, dt); drawParticle(p) }

    // 短命效果
    drawEffects(dt)

    // 闪电（最上层）
    updateLightning(dt, now); drawLightning()
    updateShooting(now)

    ctx.globalAlpha = 1
    raf = requestAnimationFrame(frame)
  }

  // ── 对外接口 ─────────────────────────────────────────────────────────
  const setCondition = (c) => {
    if (!CONDITIONS.includes(c)) c = 'unknown'
    if (c === condition && particles.length > 0) return
    condition = c; if (!preview) rebuild()
  }
  const setPreview = (c) => {
    if (c && !CONDITIONS.includes(c)) c = null
    preview = c; rebuild()
  }
  const setIntensity = (v) => { intensity = Math.min(2.5, Math.max(0.3, v || 1)); rebuild() }
  const setOpacity = (v) => { opacity = Math.min(1, Math.max(0.05, v || 0.45)) }
  const setTone = (t) => { tone = t === 'light' ? 'light' : 'dark' }
  const setEnabled = (v) => {
    enabled = !!v
    if (enabled && !raf) { lastT = 0; raf = requestAnimationFrame(frame) }
    if (!enabled && raf) { cancelAnimationFrame(raf); raf = null }
  }
  const stats = () => ({ running: !!raf, particles: particles.length, fps, frameMs: Math.round(frameMs), condition: preview || condition, tone })
  const dispose = () => { if (raf) cancelAnimationFrame(raf); raf = null; particles = []; effects = []; spriteCache.clear(); flakeSpriteCache.clear(); sparkleSpriteCache.clear() }

  resize()
  raf = requestAnimationFrame(frame)

  return { setCondition, setPreview, setIntensity, setOpacity, setTone, setEnabled, resize, stats, dispose }
}

if (typeof module !== 'undefined' && module.exports) module.exports = { createWeatherEngine, PRESETS, CONDITIONS }
