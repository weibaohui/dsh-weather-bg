/**
 * Offline regression tests for the DSH 0.3 host-auth contract:
 * routes declare auth:'required', the new-host peer fence never touches the
 * removed connection.requestRejection API, and the legacy host falls back to
 * requestRejection (fail-closed) with non-empty JSON rejection bodies.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const plugin = require('../src/index.js')
const { __internals } = plugin

function makeHarness(options = {}) {
  const routes = []
  const warnings = []
  const authCalls = { requestRejection: 0, admit: 0 }
  let connection
  if (Object.prototype.hasOwnProperty.call(options, 'connection')) {
    connection = options.connection
  } else if (options.mode === 'new') {
    connection = {
      requestRejection: () => { authCalls.requestRejection += 1; return 403 },
      admit: () => { authCalls.admit += 1; return { rejection: 403 } },
    }
  } else {
    connection = {
      requestRejection: () => {
        authCalls.requestRejection += 1
        return options.rejection
      },
    }
  }
  const storageDomain = {
    // 永不 resolve：apply 里的 reschedule() 会挂 setInterval，resolve 会让
    // node --test 进程因事件循环不为空而挂住。路由鉴权测试不需要存储就绪。
    open: () => new Promise(() => {}),
  }
  const ctx = {
    logger: { warn: (m) => warnings.push(String(m)) },
    effect: (factory) => factory(),
    storageDomain,
    webServer: { register: (route) => routes.push(route) },
  }
  if (connection !== undefined) ctx.connection = connection
  plugin.apply(ctx, {})
  assert.equal(routes.length, 1, 'the API route must be registered')
  return { routes, warnings, getAuthCalls: () => ({ ...authCalls }) }
}

const call = async (route, method, url, options = {}) => {
  const req = { method, url, on: (event, fn) => { if (event === 'end') fn() } }
  const res = { statusCode: null, headers: {}, body: '' }
  res.writeHead = (status, headers) => { res.statusCode = status; res.headers = headers || {} }
  res.end = (payload) => { res.body = payload === undefined || payload === null ? '' : String(payload) }
  if (options.mode === 'new') await route.handler(req, res, options.peer)
  else await route.handler(req, res)
  let json = null
  if (res.body) { try { json = JSON.parse(res.body) } catch { /* 非 JSON 由 rawBody 断言 */ } }
  return { status: res.statusCode, headers: res.headers, rawBody: res.body, json }
}

test('normalizeAuthStatus 只收 400-599，非法值回落 403', () => {
  assert.equal(__internals.normalizeAuthStatus(401), 401)
  assert.equal(__internals.normalizeAuthStatus(503), 503)
  assert.equal(__internals.normalizeAuthStatus(200), 403)
  assert.equal(__internals.normalizeAuthStatus('404'), 404)
  assert.equal(__internals.normalizeAuthStatus('junk'), 403)
  assert.equal(__internals.normalizeAuthStatus(null), 403)
})

test('新宿主：路由声明 auth required', () => {
  const { routes } = makeHarness({ mode: 'new' })
  assert.equal(routes[0].auth, 'required')
})

test('新宿主：owner peer 放行且绝不调用已删除的 connection API', async () => {
  const { routes, getAuthCalls } = makeHarness({ mode: 'new' })
  const ownerPeer = { principal: { kind: 'owner' }, signal: new AbortController().signal }
  const res = await call(routes[0], 'GET', '/dsh-weather-bg/api/config', { mode: 'new', peer: ownerPeer })
  assert.equal(res.status, 200)
  assert.deepEqual(getAuthCalls(), { requestRejection: 0, admit: 0 })
})

test('新宿主：无 peer / 非 owner / 已中止 peer 返回非空 JSON 403/401', async () => {
  const { routes } = makeHarness({ mode: 'new' })
  const cases = [
    { peer: undefined, status: 403, pattern: /peer/i },
    { peer: null, status: 403, pattern: /peer/i },
    { peer: {}, status: 403, pattern: /owner/i },
    { peer: { principal: { kind: 'user' } }, status: 403, pattern: /owner/i },
    { peer: { principal: { kind: 'owner' }, signal: AbortSignal.abort() }, status: 401, pattern: /unauthorized/i },
  ]
  for (const { peer, status, pattern } of cases) {
    const res = await call(routes[0], 'GET', '/dsh-weather-bg/api/config', { mode: 'new', peer })
    assert.equal(res.status, status, JSON.stringify({ peer }))
    assert.match(res.headers['content-type'], /^application\/json/)
    assert.match(res.headers['cache-control'], /no-store/)
    assert.ok(res.rawBody.length > 0, '拒绝响应 body 不能为空')
    assert.match(String(res.json && res.json.error), pattern)
  }
})

test('旧宿主：requestRejection 的 401/403/503 原样返回非空 JSON', async () => {
  for (const status of [401, 403, 503]) {
    const { routes } = makeHarness({ rejection: status })
    const res = await call(routes[0], 'GET', '/dsh-weather-bg/api/config')
    assert.equal(res.status, status)
    assert.match(res.headers['content-type'], /^application\/json/)
    assert.match(res.headers['cache-control'], /no-store/)
    assert.ok(res.rawBody.length > 0)
    assert.match(String(res.json && res.json.error), status === 401 ? /unauthorized/i : status === 503 ? /unavailable/i : /forbidden/i)
  }
})

test('旧宿主：非法拒绝值回落 403 JSON', async () => {
  for (const rejection of [200, 'junk', {}, true]) {
    const { routes } = makeHarness({ rejection })
    const res = await call(routes[0], 'GET', '/dsh-weather-bg/api/config')
    assert.equal(res.status, 403, String(typeof rejection))
    assert.ok(res.rawBody.length > 0)
  }
})

test('旧宿主：connection/requestRejection 抛错时 fail-closed 403 JSON', async () => {
  const throwingConnection = { get requestRejection() { throw new Error('boom') } }
  const { routes } = makeHarness({ connection: throwingConnection })
  const res = await call(routes[0], 'GET', '/dsh-weather-bg/api/config')
  assert.equal(res.status, 403)
  assert.ok(res.rawBody.length > 0)
})

test('旧宿主：只有 admit 的过渡宿主没有 peer 时 fail-closed 403', async () => {
  const { routes } = makeHarness({ connection: { admit: () => ({ rejection: 403 }) } })
  const res = await call(routes[0], 'GET', '/dsh-weather-bg/api/config')
  assert.equal(res.status, 403)
  assert.match(String(res.json && res.json.error), /peer/i)
})

test('更早宿主：没有 connection 服务时保持放行', async () => {
  const { routes } = makeHarness({ connection: undefined })
  const res = await call(routes[0], 'GET', '/dsh-weather-bg/api/config')
  assert.equal(res.status, 200)
})
