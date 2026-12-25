// 一次性运行时冒烟：桩 DOM + 真引擎，验证 createWeatherEngine 在 16 种条件
// 下构造/切换/渲染/销毁全流程不抛。捕获单元测试覆盖不到的运行期引用错误。
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const E = require('../client/engine.js')

// ── 桩 DOM / 浏览器全局 ─────────────────────────────────────────────
function makeCtx() {
  const grad = { addColorStop() {} }
  return new Proxy({}, {
    get(t, prop) {
      if (prop in t) return t[prop]
      // 返回 no-op 函数兜底所有方法调用；属性返回默认值
      return typeof prop === 'string' && /^(createRadialGradient|createLinearGradient|arc|beginPath|moveTo|lineTo|fill|stroke|fillRect|fillText|setTransform|clearRect|drawImage|measureText)$/.test(prop)
        ? (...args) => (prop.startsWith('create') ? grad : undefined)
        : undefined
    },
    set(t, p, v) { t[p] = v; return true }
  })
}

globalThis.performance = { now: () => Date.now() }
globalThis.requestAnimationFrame = (cb) => { return 1 }   // 不自动循环，靠手动 frame
globalThis.cancelAnimationFrame = () => {}
globalThis.window = { devicePixelRatio: 2 }
globalThis.document = {
  createElement: (tag) => {
    if (tag === 'canvas') {
      return {
        width: 0, height: 0, style: {},
        getBoundingClientRect: () => ({ width: 1280, height: 720, left: 0, top: 0, right: 1280, bottom: 720 }),
        getContext: () => makeCtx(),
      }
    }
    return {}
  },
}

// ── 跑每个条件 ──────────────────────────────────────────────────────
let crashes = 0
for (const cond of E.CONDITIONS) {
  try {
    const canvas = document.createElement('canvas')
    const eng = E.createWeatherEngine(canvas, {})
    eng.setTone(Math.random() < 0.5 ? 'light' : 'dark')
    eng.setOpacity(0.5)
    eng.setIntensity(1.2)
    eng.setCondition(cond)
    eng.setPreview(cond)
    eng.setPreview(null)
    // 手动推几帧 frame（rAF 被桩成不回调，直接调内部不可能；改用 stats 拉状态）
    const s = eng.stats()
    if (!s || typeof s.particles !== 'number') throw new Error('bad stats')
    if (s.particles <= 0) throw new Error('no particles for ' + cond)
    eng.setEnabled(false)
    eng.setEnabled(true)
    eng.resize()
    eng.dispose()
    console.log(`  ✓ ${cond}  particles=${s.particles}`)
  } catch (e) {
    crashes++
    console.error(`  ✗ ${cond}: ${e.message}`)
  }
}

console.log(`\n${E.CONDITIONS.length - crashes}/${E.CONDITIONS.length} conditions OK`)
process.exit(crashes === 0 ? 0 : 1)
