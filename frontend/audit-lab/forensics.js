// 取证编排：把“采集动作 → 共用清单读取 → 台账证据 → 目录待办”串成一条链，
// 供页面按钮与 window.auditForensics 调试接口共用。
import { captureTarget } from './measurement.js'
import { TARGETS } from './targets/index.js'
import { getRelease } from './releases.js'
import { getReleaseProof } from './targets/build-material.js'
import {
  attachTodoEvidence,
  createCatalogTodo,
  markTodoFailed,
  saveEvidence,
} from './ledger.js'

/**
 * 执行一次入口取证。
 * @param {object} options
 * @param {'graph'|'compat'|'catalogue'} options.target
 * @param {string} options.registration
 * @param {boolean} [options.detail]
 * @param {string} [options.releaseId] 本次操作绑定的发布版本（在发起时固定）
 */
export async function runCapture({ target, registration, detail = true, releaseId = 'v1' }) {
  if (!TARGETS[target]) throw new Error(`未知取证入口：${target}`)
  const release = getRelease(releaseId)
  const reg = String(registration || '').trim() || `${target.toUpperCase()}-${Date.now()}`

  // 目录详情在清单返回前就登记待办，值班/接班人能看到“目录仍在等待共同的旧清单”。
  let todo = null
  if (target === 'catalogue' && detail) {
    todo = createCatalogTodo({ registration: reg, releaseId: release.id, releaseLabel: release.label })
  }

  try {
    const record = await captureTarget(TARGETS[target], {
      detail,
      registration: reg,
      target,
      releaseId: release.id,
    })

    // 清单读取已在详情检查中经由共享存储完成（命中缓存时无网络传输）。
    const proof = getReleaseProof(release.id)
    record.releaseId = release.id
    record.releaseLabel = release.label
    record.manifestUrl = release.manifestUrl
    record.manifestFingerprint = proof.fingerprint ?? null
    record.manifestLoadedAt = proof.loadedAt ?? null
    record.manifestRequests = proof.requests ?? 0

    const stored = saveEvidence(record)
    let linkedTodo = todo
    if (todo) linkedTodo = attachTodoEvidence(todo.id, stored.id)
    return { record: stored, todo: linkedTodo }
  } catch (error) {
    if (todo) markTodoFailed(todo.id, error.message)
    throw error
  }
}
