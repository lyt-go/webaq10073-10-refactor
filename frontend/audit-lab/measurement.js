function simpleEntry(entry) {
  return {
    url: entry.name,
    initiator: entry.initiatorType,
    started: Math.round(entry.startTime * 10) / 10,
    ended: Math.round(entry.responseEnd * 10) / 10,
    transferred: entry.transferSize,
    body: entry.encodedBodySize,
  }
}

export async function captureTarget(load, { detail, registration, target, releaseId = null }) {
  const started = performance.now()
  const feature = await load()
  const result = await feature.inspect(detail, { releaseId })
  // Request entries are observed on the same page and within this actual operation.
  const finished = performance.now()
  const resources = performance.getEntriesByType('resource')
    .filter(entry => entry.startTime >= started && entry.responseEnd <= finished)
    .map(simpleEntry)
  return {
    registration,
    target,
    detail,
    releaseId: result.releaseId ?? releaseId,
    label: result.label,
    facts: result.facts,
    buildEntry: feature.entryURL,
    // 目录详情返回的完整资源清单（保序、不截断）
    catalogResources: result.catalogResources ?? null,
    artifactCount: result.artifactCount ?? null,
    transferred: resources.reduce((total, entry) => total + entry.transferred, 0),
    resources,
  }
}
