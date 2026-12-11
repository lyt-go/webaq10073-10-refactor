// 图谱详情与资源目录详情共用的构建清单读取入口。
// 底层走 manifest-store：按发布版本缓存、同版本并发去重、迟到响应不串版本。
import { manifestStore } from '../manifest-store.js'
import { DEFAULT_RELEASE_ID, getRelease } from '../releases.js'

const envBase = (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.BASE_URL) || '/'
const BASE_URL = envBase.endsWith('/') ? envBase : `${envBase}/`

// 生产构建生成的 Vite 清单（保持原有默认地址，供既有调用方与直接引用使用）。
export const BUILD_MANIFEST_URL = `${BASE_URL}audit-build-manifest.json`
const BUILD_SLOT = '__build-manifest__'

/** 读取当前生产构建清单（旧行为：audit-build-manifest.json），同样享受缓存去重。 */
export function readBuildManifest() {
  return manifestStore.read({ id: BUILD_SLOT, url: BUILD_MANIFEST_URL, label: '当前构建' })
}

/**
 * 按本次取证选定的发布版本读取清单。
 * 图谱 graph-details 与目录 catalogue 都通过这里取同一份发布材料。
 * @param {string} [releaseId]
 * @param {{ force?: boolean }} [options]
 */
export function readDetailManifest(releaseId = DEFAULT_RELEASE_ID, options = {}) {
  const release = getRelease(releaseId)
  return manifestStore.read({ id: release.id, url: release.manifestUrl, label: release.label }, options)
}

/** 不触发网络，读取某发布版本清单的证明快照（指纹、加载时刻、请求次数）。 */
export function getReleaseProof(releaseId) {
  const release = getRelease(releaseId)
  const slot = manifestStore.peek(release.id)
  if (!slot || slot.status !== 'ready') {
    return { releaseId: release.id, releaseLabel: release.label, url: release.manifestUrl, status: slot?.status ?? 'idle', fingerprint: null, loadedAt: null, requests: slot?.requests ?? 0 }
  }
  return {
    releaseId: release.id,
    releaseLabel: release.label,
    url: slot.url,
    status: 'ready',
    fingerprint: slot.fingerprint,
    loadedAt: slot.loadedAt,
    requests: slot.requests,
  }
}

export { manifestStore }
