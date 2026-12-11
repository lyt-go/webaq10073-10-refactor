import { readDetailManifest } from './build-material.js'

// 由构建清单还原构建关系：从取证入口 audit-lab.html 出发，
// 按同步 imports / 按需 dynamicImports 遍历，保留“同步/按需 父 → 子”关系文案。
export async function graphEdges(releaseIdOrManifest) {
  const manifest = releaseIdOrManifest && typeof releaseIdOrManifest === 'object'
    ? releaseIdOrManifest
    : await readDetailManifest(releaseIdOrManifest ?? undefined)
  const root = manifest['audit-lab.html']
  if (!root) throw new Error('构建清单缺少取证入口')

  const seen = new Set()
  const result = []
  function visit(parent) {
    if (seen.has(parent.file)) return
    seen.add(parent.file)
    const edges = [
      ...(parent.imports ?? []).map(key => [key, '同步']),
      ...(parent.dynamicImports ?? []).map(key => [key, '按需']),
    ]
    for (const [key, label] of edges) {
      const child = manifest[key]
      if (!child) continue
      result.push(`${label} ${parent.file} → ${child.file}`)
      visit(child)
    }
  }
  visit(root)
  return result
}
