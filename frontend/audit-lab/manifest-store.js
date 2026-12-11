// 发布感知的构建清单读取层。
//
// 设计要点：
// 1. 图谱详情（graph-details）与资源目录详情（catalogue）共用同一个读取入口；
// 2. 清单按“发布版本”分槽缓存：同一页面、同一生产版本成功读取一次后，
//    再次打开详情直接命中缓存，不再发起网络请求、不再产生传输字节；
// 3. 同一版本的并发读取共享同一个 in-flight Promise（同次观察里的图谱与目录
//    等待的是“同一份旧清单”）；
// 4. 切换发布版本不会取消或改写旧版本的读取：迟到的旧清单只会落回旧版本槽位，
//    新版本槽位独立读取，互不污染。

function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  const keys = Object.keys(value).sort()
  return `{${keys.map(key => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`
}

export async function fingerprintManifest(manifest) {
  const input = new TextEncoder().encode(canonicalJson(manifest))
  if (globalThis.crypto?.subtle) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', input)
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
  }
  // 非安全上下文的兜底指纹（仅用于核对，不承担安全用途）
  let hash = 0x811c9dc5
  const text = canonicalJson(manifest)
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return `fnv1a-${(hash >>> 0).toString(16).padStart(8, '0')}`
}

export function createManifestStore(options = {}) {
  // 惰性读取全局 fetch，便于测试替换 globalThis.fetch；浏览器中行为与直接绑定一致。
  const fetchImpl = options.fetchImpl ?? ((url, init) => globalThis.fetch(url, init))
  const now = options.now ?? (() => Date.now())
  /** @type {Map<string, any>} */
  const slots = new Map()
  /** @type {Set<(event: any) => void>} */
  const listeners = new Set()

  function snapshot(slot) {
    return {
      key: slot.key,
      url: slot.url ?? null,
      status: slot.status, // idle | loading | ready | error
      requests: slot.requests ?? 0,
      loadedAt: slot.loadedAt ?? null,
      fingerprint: slot.fingerprint ?? null,
      manifest: slot.status === 'ready' ? slot.manifest : null,
      error: slot.error?.message ?? null,
    }
  }

  function emit(slot) {
    const event = snapshot(slot)
    for (const listener of listeners) {
      try {
        listener(event)
      } catch {
        // 监听方渲染失败不应影响清单读取
      }
    }
  }

  /**
   * 读取某个发布版本的构建清单。
   * @param {{ id: string, url: string, label?: string }} release
   * @param {{ force?: boolean }} [options] force=true 时即使已缓存也重新发起请求
   * @returns {Promise<Record<string, any>>} 清单 JSON
   */
  async function read(release, options = {}) {
    const key = String(release.id)
    let slot = slots.get(key)
    if (!slot) {
      slot = { key, url: release.url, status: 'idle', requests: 0 }
      slots.set(key, slot)
    }
    slot.url = release.url
    slot.label = release.label ?? slot.label ?? key

    if (options.force && slot.status === 'ready') {
      slot.status = 'idle'
      slot.manifest = null
      slot.promise = null
    }

    // 已成功读取：同一生产版本在本页面生命周期内不再发生第二次网络传输。
    if (slot.status === 'ready') return slot.manifest

    // 同版本并发读取共享同一个请求（图谱与目录同次观察共用旧清单）。
    if (slot.status === 'loading' && slot.promise) return slot.promise

    slot.status = 'loading'
    slot.error = null
    slot.requests += 1
    emit(slot)

    const promise = (async () => {
      const response = await fetchImpl(release.url, {
        cache: 'no-cache',
        headers: { accept: 'application/json' },
      })
      if (!response || !response.ok) {
        throw new Error(`构建清单请求失败（${response?.status ?? '无响应'}）：${release.url}`)
      }
      const manifest = await response.json()
      if (!manifest || typeof manifest !== 'object') throw new Error(`构建清单内容无法识别：${release.url}`)
      const fingerprint = await fingerprintManifest(manifest)
      // 关键：无论当前选择的发布版本是否已经切换，结果只写回自己的版本槽。
      slot.manifest = manifest
      slot.fingerprint = fingerprint
      slot.loadedAt = now()
      slot.status = 'ready'
      slot.error = null
      emit(slot)
      return manifest
    })()

    slot.promise = promise
    promise.catch(() => {
      if (slot.status === 'loading') {
        slot.status = 'error'
        emit(slot)
      }
    })
    return promise
  }

  /** 不触发网络，返回某版本槽的当前快照。 */
  function peek(releaseId) {
    const slot = slots.get(String(releaseId))
    return slot ? snapshot(slot) : null
  }

  function subscribe(listener) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }

  /** 测试/重置用途：清空全部版本槽（页面正常业务流程不调用）。 */
  function reset() {
    slots.clear()
    emit({ key: '*', status: 'idle', requests: 0 })
  }

  function requestCount(releaseId) {
    return slots.get(String(releaseId))?.requests ?? 0
  }

  return { read, peek, subscribe, reset, requestCount }
}

// 页面内单例：图谱与目录、表单采集与详情按钮都使用同一个存储。
export const manifestStore = createManifestStore()
