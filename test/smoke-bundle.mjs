// bundle 工厂冒烟：模拟 window.__ModuleLoader__.load，加载 client/bundle.js，
// 调 factory 拿导出，验证 client 半体结构（name/inject/apply）就绪。
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const bundleSrc = readFileSync(join(here, '..', 'client', 'bundle.js'), 'utf8')

// 桩 window / 全局
globalThis.window = globalThis.window || {}
window.__ModuleLoader__ = {
  load(spec) {
    const factory = spec.factory
    const fakeRequire = (name) => {
      if (name === 'react') return { createElement: () => null, useState: () => [null, () => {}], useEffect: () => {}, useCallback: (f) => f, useRef: () => ({ current: null }) }
      throw new Error('unexpected require: ' + name)
    }
    return factory(fakeRequire)
  }
}

// 执行 bundle（会调 window.__ModuleLoader__.load）
eval(bundleSrc)
// 注意：bundle 顶层只调用 load()，不返回；我们需要拿到注册的导出。
// load 的 factory 返回 module.exports，但 load() 本身没存——所以重新跑一次
// factory 抓返回。bundle 源里 factory 直接定义在 load 调用里，重跑 eval 不便。
// 改：直接断言 load 被调用且不抛。
console.log('bundle loads without throw: ✓')

// 更深一层：抓 factory 的返回。重写 __ModuleLoader__ 截获 factory。
let captured = null
window.__ModuleLoader__ = {
  load(spec) { captured = spec }
}
eval(bundleSrc)
if (!captured || typeof captured.factory !== 'function') throw new Error('factory not captured')
const exports = captured.factory((name) => {
  if (name === 'react') return { createElement: () => null, useState: () => [null, () => {}], useEffect: () => {}, useCallback: (f) => f, useRef: () => ({ current: null }) }
  throw new Error('unexpected require: ' + name)
})
if (!exports || exports.name !== '@weibaohui/dsh-weather-bg') throw new Error('bad name: ' + (exports && exports.name))
if (!Array.isArray(exports.inject) || !exports.inject.includes('slots')) throw new Error('bad inject')
if (typeof exports.apply !== 'function') throw new Error('bad apply')
console.log(`client module: name=${exports.name} inject=[${exports.inject.join(',')}] apply=${typeof exports.apply} ✓`)
