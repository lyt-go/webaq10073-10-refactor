// 取证入口的懒加载映射。main.js 与 forensics 编排共用同一份。
export const TARGETS = {
  graph: () => import('./graph.js'),
  compat: () => import('./compat.js'),
  catalogue: () => import('./catalogue.js'),
}
