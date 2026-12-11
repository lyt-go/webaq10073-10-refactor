// 构建清单的资源枚举与版本差异计算。
// 枚举严格按清单对象的插入顺序展开，不做前 N 条截断，
// 因此“新增资源排在旧版已有资源之后”时仍会出现在目录列表末尾并可被检索到。

const HASH_SUFFIX = /-[A-Za-z0-9_]{8,}(?=\.[^.]+$)/
const VERSION_SUFFIX = /-v?\d+(?:\.\d+)*(?=\.[^.]+$)/

/** 去掉 Vite 内容哈希与版本号后缀，用于把“换名的同一资源”识别为变更。 */
export function stableResourceName(resourcePath) {
  const base = String(resourcePath || '').split('/').pop()
  return base.replace(HASH_SUFFIX, '').replace(VERSION_SUFFIX, '')
}

/**
 * 按清单插入顺序收集全部发布资源（入口文件、CSS、assets）。
 * 与旧 catalogue 事实口径一致：new Set(所有 entry.file + css + assets)。
 */
export function collectCatalogResources(manifest) {
  const ordered = []
  const seen = new Set()
  const push = (name, kind, ownerKey) => {
    if (!name || seen.has(name)) return
    seen.add(name)
    ordered.push({ name, kind, ownerKey: ownerKey ?? null, stable: stableResourceName(name) })
  }
  for (const [key, entry] of Object.entries(manifest ?? {})) {
    if (!entry || typeof entry !== 'object') continue
    if (entry.file) push(entry.file, entry.isEntry ? '入口产物' : '构建产物', key)
    for (const css of entry.css ?? []) push(css, '样式', key)
    for (const asset of entry.assets ?? []) push(asset, '静态资源', key)
  }
  return ordered
}

function indexResources(resources) {
  const exact = new Map()
  const stable = new Map()
  for (const resource of resources) {
    exact.set(resource.name, resource)
    if (!stable.has(resource.stable)) stable.set(resource.stable, resource)
  }
  return { exact, stable }
}

/**
 * 比较 base（旧发布）与 target（新发布）两份清单。
 * 返回按清单顺序组织的 added / removed / changed，以及顶层入口键差异。
 */
export function diffManifests(baseManifest, targetManifest) {
  const baseResources = collectCatalogResources(baseManifest)
  const targetResources = collectCatalogResources(targetManifest)
  const baseIndex = indexResources(baseResources)
  const targetIndex = indexResources(targetResources)

  const added = []
  const changed = []
  for (const resource of targetResources) {
    if (baseIndex.exact.has(resource.name)) continue
    const prior = baseIndex.stable.get(resource.stable)
    if (prior && prior.name !== resource.name) {
      changed.push({ ...resource, previousName: prior.name, change: 'renamed' })
    } else {
      added.push(resource)
    }
  }

  const removed = []
  for (const resource of baseResources) {
    if (targetIndex.exact.has(resource.name)) continue
    const next = targetIndex.stable.get(resource.stable)
    if (next && next.name !== resource.name) {
      // 已在 changed 中记录为改名/内容变更
      continue
    }
    removed.push(resource)
  }

  const baseKeys = new Set(Object.keys(baseManifest ?? {}))
  const targetKeys = new Set(Object.keys(targetManifest ?? {}))
  const entriesAdded = [...targetKeys].filter(key => !baseKeys.has(key))
  const entriesRemoved = [...baseKeys].filter(key => !targetKeys.has(key))

  return {
    baseCount: baseResources.length,
    targetCount: targetResources.length,
    added,
    removed,
    changed,
    entriesAdded,
    entriesRemoved,
    hasDifferences: added.length + removed.length + changed.length + entriesAdded.length + entriesRemoved.length > 0,
  }
}

/** 给当前版本资源标注相对另一版本的差异状态（保持原顺序）。 */
export function annotateResources(manifest, comparisonManifest) {
  const resources = collectCatalogResources(manifest)
  if (!comparisonManifest) {
    return resources.map(resource => ({ ...resource, diff: 'unknown' }))
  }
  const diff = diffManifests(comparisonManifest, manifest)
  const addedNames = new Set(diff.added.map(item => item.name))
  const changedMap = new Map(diff.changed.map(item => [item.name, item.previousName]))
  const removedStable = new Set(diff.removed.map(item => item.stable))
  return resources.map(resource => {
    if (addedNames.has(resource.name)) return { ...resource, diff: 'added' }
    if (changedMap.has(resource.name)) return { ...resource, diff: 'changed', previousName: changedMap.get(resource.name) }
    if (removedStable.has(resource.stable)) return { ...resource, diff: 'removed' }
    return { ...resource, diff: 'same' }
  })
}

export function filterResources(resources, query, { diffOnly = false } = {}) {
  const keyword = String(query ?? '').trim().toLowerCase()
  return resources.filter(resource => {
    if (diffOnly && resource.diff === 'same') return false
    if (!keyword) return true
    return [resource.name, resource.kind, resource.ownerKey ?? '', resource.previousName ?? '']
      .some(field => String(field).toLowerCase().includes(keyword))
  })
}

export const DIFF_LABELS = {
  added: '新增',
  changed: '变更',
  removed: '移除',
  same: '一致',
  unknown: '待比对',
}
