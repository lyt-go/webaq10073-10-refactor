// 取证页可切换的发布版本登记。
// 每个版本对应一份独立的构建清单材料（URL 互不相同），
// 清单读取层按这里的 id 分槽缓存，保证图谱/目录使用的清单与当前发布相匹配。

const envBase = (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.BASE_URL) || '/'
const BASE_URL = envBase.endsWith('/') ? envBase : `${envBase}/`

export const RELEASES = [
  {
    id: 'v1',
    version: '1.0.0',
    label: '旧版发布',
    shortLabel: '旧版',
    manifestPath: 'releases/v1/audit-build-manifest.json',
    manifestUrl: `${BASE_URL}releases/v1/audit-build-manifest.json`,
    summary: '旧版取证材料：已领取旧版图谱预算复核，资源目录待共同的旧清单完成。',
  },
  {
    id: 'v2',
    version: '2.0.0',
    label: '新版发布',
    shortLabel: '新版',
    manifestPath: 'releases/v2/audit-build-manifest.json',
    manifestUrl: `${BASE_URL}releases/v2/audit-build-manifest.json`,
    summary: '新版取证材料：清单末尾在旧版资源之后追加了新资源，并包含差异资源。',
  },
]

export const DEFAULT_RELEASE_ID = 'v1'

export function getRelease(releaseId) {
  return RELEASES.find(release => release.id === releaseId) ?? RELEASES[0]
}

export function getOtherRelease(releaseId) {
  return RELEASES.find(release => release.id !== releaseId) ?? RELEASES[RELEASES.length - 1]
}

export function releaseLabel(releaseId) {
  return getRelease(releaseId).label
}
