import { readDetailManifest } from './build-material.js'
import { collectCatalogResources } from '../manifest-diff.js'

export const entryURL = import.meta.url

export async function inspect(detail, context = {}) {
  const { entryNames } = await import('./placement.js')
  const facts = [`资源入口 ${entryNames.catalogue}`]
  let catalogResources = null
  let artifactCount = 0
  if (detail) {
    const manifest = await readDetailManifest(context.releaseId)
    // 保留既有口径：全部 entry.file + css + assets 去重后的发布资源数。
    const artifacts = new Set(Object.values(manifest).flatMap(entry => [entry.file, ...(entry.css ?? []), ...(entry.assets ?? [])]))
    artifactCount = artifacts.size
    facts.push(`构建清单记录 ${artifactCount} 份发布资源`, ...Array.from(artifacts).slice(0, 4))
    // 完整目录列表（不截断、保序），供目录列表与差异核对使用。
    catalogResources = collectCatalogResources(manifest)
  }
  return {
    label: '资源目录',
    facts,
    releaseId: context.releaseId ?? null,
    catalogResources,
    artifactCount,
  }
}
