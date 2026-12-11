const KEY = 'bundle-audit-desk:browser-evidence-v1'

function emptyState() {
  return { evidence: [], reviews: [], reports: [], todos: [] }
}

export function readLedger() {
  const stored = localStorage.getItem(KEY)
  if (!stored) return emptyState()
  try {
    const state = JSON.parse(stored)
    return {
      evidence: Array.isArray(state.evidence) ? state.evidence : [],
      reviews: Array.isArray(state.reviews) ? state.reviews : [],
      reports: Array.isArray(state.reports) ? state.reports : [],
      // 目录待办/交班衔接是后加的台账，旧数据迁移为空数组。
      todos: Array.isArray(state.todos) ? state.todos : [],
    }
  } catch {
    return emptyState()
  }
}

function writeState(state) {
  localStorage.setItem(KEY, JSON.stringify(state))
  // 同页内任何台账写入都通知界面（如清单仍在途中时先展示“目录待办等待中”）。
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent('audit-ledger-change'))
  }
}

function append(kind, row) {
  const state = readLedger()
  state[kind].push(row)
  writeState(state)
  return row
}

function nowIso() {
  return new Date().toISOString()
}

function uid() {
  const randomUuid = globalThis.crypto?.randomUUID?.bind(globalThis.crypto)
  if (typeof randomUuid === 'function') return randomUuid()
  return `id-${Date.now().toString(16)}-${Math.random().toString(16).slice(2, 10)}`
}

function pushHistory(todo, type, note) {
  todo.history = Array.isArray(todo.history) ? todo.history : []
  todo.history.push({ at: nowIso(), type, note })
}

export function saveEvidence(record) {
  return append('evidence', { id: uid(), createdAt: nowIso(), ...record })
}

export function reviewBudget(evidenceId, limit, extra = {}) {
  const evidence = readLedger().evidence.find(record => record.id === evidenceId)
  if (!evidence) throw new Error('请先选择一条浏览器采集记录')
  if (!Number.isSafeInteger(limit) || limit < 0) throw new Error('请输入非负整数字节上限')
  return append('reviews', {
    id: uid(),
    evidenceId,
    registration: evidence.registration,
    target: evidence.target,
    limit,
    transferred: evidence.transferred,
    approved: evidence.transferred <= limit,
    // 复核与取证时选定的发布版本/清单证明绑定，不随页面切换版本而改变。
    releaseId: evidence.releaseId ?? null,
    releaseLabel: evidence.releaseLabel ?? null,
    manifestUrl: evidence.manifestUrl ?? evidence.buildEntry ?? null,
    manifestFingerprint: evidence.manifestFingerprint ?? null,
    ...extra,
    createdAt: nowIso(),
  })
}

/**
 * 签发审计报告。
 * 业务约束：一笔预算复核最多签发一份报告；若带 todoId，还必须满足目录待办状态，
 * 已结束/已转交/已签发的旧目录待办不能再产生签发，杜绝新旧两条链重复签发。
 */
export function publishReport(reviewId, options = {}) {
  const { todoId = null } = options
  const state = readLedger()
  const review = state.reviews.find(record => record.id === reviewId)
  if (!review?.approved) throw new Error('只能使用已通过的预算复核签发')
  const evidence = state.evidence.find(record => record.id === review.evidenceId)
  if (!evidence) throw new Error('该复核的浏览器采集记录已不可用')

  if (state.reports.some(report => report.reviewId === reviewId)) {
    throw new Error('该预算复核已签发过审计报告，同一笔复核不能重复签发')
  }

  let todo = null
  if (todoId) {
    todo = state.todos.find(item => item.id === todoId)
    if (!todo) throw new Error('关联的目录待办不存在')
    if (todo.status === 'closed-superseded') {
      throw new Error('旧目录待办已用新版材料另立复核并明确结束，不能再按旧待办签发')
    }
    if (todo.status === 'issued' || todo.reportId) {
      throw new Error('该目录待办已经签发，不能重复办理')
    }
    if (todo.reviewId && todo.reviewId !== reviewId) {
      throw new Error('该目录待办关联的是另一笔复核，不能交叉签发')
    }
  }

  const report = append('reports', {
    id: uid(),
    reviewId,
    evidenceId: evidence.id,
    registration: evidence.registration,
    target: evidence.target,
    transferred: review.transferred,
    buildEntry: evidence.buildEntry,
    releaseId: review.releaseId ?? evidence.releaseId ?? null,
    releaseLabel: review.releaseLabel ?? evidence.releaseLabel ?? null,
    manifestUrl: review.manifestUrl ?? evidence.manifestUrl ?? null,
    manifestFingerprint: review.manifestFingerprint ?? evidence.manifestFingerprint ?? null,
    todoId: todo ? todo.id : null,
    originTodoId: review.originTodoId ?? null,
    proof: {
      resourceRows: Array.isArray(evidence.resources) ? evidence.resources.length : 0,
      artifactCount: evidence.artifactCount ?? null,
      byteTotal: evidence.transferred,
    },
    createdAt: nowIso(),
  })

  if (todo) {
    const latest = readLedger()
    const targetTodo = latest.todos.find(item => item.id === todo.id)
    if (targetTodo) {
      targetTodo.status = 'issued'
      targetTodo.reportId = report.id
      targetTodo.updatedAt = nowIso()
      pushHistory(targetTodo, 'issued', `已按原记录签发报告 ${report.id}`)
      writeState(latest)
    }
  }
  return report
}

// ===== 资源目录待办与交班衔接 =====

export function createCatalogTodo({ registration, releaseId, releaseLabel, evidenceId = null }) {
  const todo = {
    id: uid(),
    kind: 'catalogue',
    registration: String(registration || '未命名登记'),
    releaseId: releaseId ?? null,
    releaseLabel: releaseLabel ?? null,
    status: evidenceId ? 'ready' : 'waiting',
    evidenceId: evidenceId ?? null,
    reviewId: null,
    reportId: null,
    supersededByReviewId: null,
    createdAt: nowIso(),
    updatedAt: nowIso(),
    history: [{ at: nowIso(), type: 'created', note: evidenceId ? '目录详情证据已取得' : '已打开资源目录详情，等待共用构建清单返回' }],
  }
  return append('todos', todo)
}

export function getCatalogTodo(todoId) {
  return readLedger().todos.find(todo => todo.id === todoId) ?? null
}

export function listCatalogTodos() {
  return readLedger().todos.slice().sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
}

function mutateTodo(todoId, mutate, note) {
  const state = readLedger()
  const todo = state.todos.find(item => item.id === todoId)
  if (!todo) throw new Error('目录待办不存在')
  mutate(todo)
  todo.updatedAt = nowIso()
  if (note) pushHistory(todo, note.type ?? 'updated', note.text)
  writeState(state)
  return todo
}

export function attachTodoEvidence(todoId, evidenceId) {
  return mutateTodo(todoId, todo => {
    todo.evidenceId = evidenceId
    if (todo.status === 'waiting' || todo.status === 'failed') todo.status = 'ready'
  }, { type: 'evidence', text: `目录完整证据已保存（采集记录 ${evidenceId}）` })
}

export function markTodoFailed(todoId, message) {
  if (!todoId) return null
  return mutateTodo(todoId, todo => {
    todo.status = 'failed'
    todo.error = message
  }, { type: 'failed', text: message })
}

/** 值班人选择路径 A：让目录按原记录（旧发布证据）完成旧版预算复核。 */
export function reviewCatalogTodo(todoId, limit) {
  const todo = getCatalogTodo(todoId)
  if (!todo) throw new Error('目录待办不存在')
  if (todo.status === 'closed-superseded') {
    throw new Error('旧目录待办已明确结束并由新版复核接续，不能再回到旧待办复核')
  }
  if (todo.status === 'issued' || todo.reportId) throw new Error('该目录待办已签发，不能重复复核')
  if (!todo.evidenceId) throw new Error('共同的旧清单尚未返回，目录还不能按原记录复核')
  if (todo.reviewId) return readLedger().reviews.find(review => review.id === todo.reviewId) ?? null
  const review = reviewBudget(todo.evidenceId, limit)
  mutateTodo(todoId, target => {
    target.reviewId = review.id
    target.status = 'reviewed'
  }, { type: 'reviewed', text: `已按原记录完成${todo.releaseLabel ?? '原发布'}预算复核 ${review.id}（${review.approved ? '通过' : '超限'}）` })
  return review
}

/** 路径 A 收尾：用该待办自己的旧复核签发旧版报告。 */
export function issueCatalogTodoReport(todoId) {
  const todo = getCatalogTodo(todoId)
  if (!todo) throw new Error('目录待办不存在')
  if (todo.status === 'closed-superseded') {
    throw new Error('旧目录待办已用新版全套材料另立复核并明确结束，不能再用旧待办签发，避免与由它转来的新复核重复签发')
  }
  if (todo.status === 'issued' || todo.reportId) {
    throw new Error('该目录待办已经签发，不能重复办理')
  }
  if (!todo.reviewId) throw new Error('请先按原记录完成旧版预算复核')
  return publishReport(todo.reviewId, { todoId: todo.id })
}

/**
 * 值班人选择路径 B：用新版全套材料另立一笔目录复核，
 * 并明确结束旧目录待办（旧待办不能再与转来的新复核重复签发）。
 * 新版证据在采集时通常已自动登记了一条目录待办，这里把它收敛为“接续待办”，
 * 使接班人视角下旧链与转来链只有一个可办理项。
 */
export function supersedeCatalogTodo(oldTodoId, newEvidenceId, limit) {
  const state = readLedger()
  const oldTodo = state.todos.find(todo => todo.id === oldTodoId)
  if (!oldTodo) throw new Error('原目录待办不存在')
  if (oldTodo.status === 'issued' || oldTodo.reportId) {
    throw new Error('旧目录待办已签发，资格已独立办结，不能再另立复核顶替')
  }
  if (oldTodo.status === 'closed-superseded') {
    throw new Error('旧目录待办已经结束，不能重复转交')
  }
  const newEvidence = state.evidence.find(record => record.id === newEvidenceId)
  if (!newEvidence) throw new Error('请先取得新版全套目录证据')
  if (newEvidence.target !== 'catalogue') throw new Error('另立目录复核必须选择资源目录的新版采集记录')

  const newReview = reviewBudget(newEvidenceId, limit, {
    originTodoId: oldTodo.id,
    transferredFromReleaseId: oldTodo.releaseId ?? null,
  })

  const latest = readLedger()
  const closedOld = latest.todos.find(item => item.id === oldTodoId)
  closedOld.status = 'closed-superseded'
  closedOld.supersededByReviewId = newReview.id
  closedOld.supersededByEvidenceId = newEvidence.id
  closedOld.replacedByTodoId = null
  closedOld.updatedAt = nowIso()
  pushHistory(closedOld, 'closed', `已用${newEvidence.releaseLabel ?? '新版发布'}全套材料另立目录复核 ${newReview.id}，旧目录待办明确结束`)

  // 收敛新版证据自带的目录待办；没有则补建一条接续待办。
  let replacement = latest.todos.find(item =>
    item.kind === 'catalogue' && item.evidenceId === newEvidence.id && item.id !== oldTodoId)
  if (replacement) {
    replacement.reviewId = newReview.id
    replacement.status = 'reviewed'
    replacement.originTodoId = oldTodo.id
    replacement.registration = newEvidence.registration
    replacement.releaseId = newEvidence.releaseId ?? replacement.releaseId
    replacement.releaseLabel = newEvidence.releaseLabel ?? replacement.releaseLabel
    replacement.updatedAt = nowIso()
    pushHistory(replacement, 'replaced', `收敛为旧待办 ${oldTodo.id} 的新版接续链，复核 ${newReview.id}`)
  } else {
    replacement = {
      id: uid(),
      kind: 'catalogue',
      registration: newEvidence.registration,
      releaseId: newEvidence.releaseId ?? null,
      releaseLabel: newEvidence.releaseLabel ?? null,
      status: 'reviewed',
      evidenceId: newEvidence.id,
      reviewId: newReview.id,
      reportId: null,
      originTodoId: oldTodo.id,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      history: [{ at: nowIso(), type: 'replaced', note: `由旧目录待办 ${oldTodo.id} 转来的新版接续复核 ${newReview.id}` }],
    }
    latest.todos.push(replacement)
  }
  closedOld.replacedByTodoId = replacement.id
  writeState(latest)
  return { oldTodo: closedOld, newReview, replacementTodo: replacement }
}

/** 通用签发表单完成后，把报告回链到正持有该复核的目录待办。 */
export function attachTodoReport(reviewId, reportId) {
  const state = readLedger()
  const todo = state.todos.find(item => item.reviewId === reviewId && item.status !== 'issued')
  if (!todo) return null
  todo.status = 'issued'
  todo.reportId = reportId
  todo.updatedAt = nowIso()
  pushHistory(todo, 'issued', `报告 ${reportId} 已签发（${todo.originTodoId ? '新版接续链' : '原记录链'}）`)
  writeState(state)
  return todo
}

/** 通用预算复核表单产生复核后，若某条 ready 目录待办正对应这条证据，自动挂上复核。 */
export function attachTodoReviewForEvidence(evidenceId, reviewId) {
  const state = readLedger()
  const todo = state.todos
    .filter(item => item.evidenceId === evidenceId && item.status === 'ready' && !item.reviewId)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0]
  if (!todo) return null
  todo.reviewId = reviewId
  todo.status = 'reviewed'
  todo.updatedAt = nowIso()
  pushHistory(todo, 'reviewed', `预算复核 ${reviewId} 已完成（来自复核表单）`)
  writeState(state)
  return todo
}

/** 找到某发布版本之外最近的一条目录采集证据（用于“新版材料另立复核”）。 */
export function findLatestCatalogueEvidence(otherReleaseId) {
  const candidates = readLedger()
    .evidence
    .filter(record => record.target === 'catalogue' && record.detail)
    .filter(record => !otherReleaseId || record.releaseId !== otherReleaseId)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
  return candidates[0] ?? null
}

/**
 * 接班人视角：从原目录台账中列出“仍有资格办理”的事项。
 * 规范链路以目录待办为单位：
 * - 未结束的待办（已取证据待复核 / 已通过待签发）；
 * - 路径 B 后由新版证据收敛出的“接续待办”（带 originTodoId）是唯一可办笔；
 * - 已 closed-superseded/issued 的旧待办不再出现；
 * - 带 originTodoId 的复核若已挂到某条待办上，不再单独重复列出。
 * 这样旧目录待办与由它转来的一笔永远不会同时可签发。
 */
export function listHandoverItems() {
  const state = readLedger()
  const reportByReview = new Map(state.reports.map(report => [report.reviewId, report]))
  const reviewLinkedToTodo = new Set(state.todos.map(todo => todo.reviewId).filter(Boolean))
  const items = []

  for (const todo of state.todos) {
    if (todo.kind !== 'catalogue') continue
    if (todo.status === 'closed-superseded' || todo.status === 'issued') continue
    const review = todo.reviewId ? state.reviews.find(item => item.id === todo.reviewId) : null
    const alreadyIssued = todo.reviewId ? reportByReview.has(todo.reviewId) : false
    if (alreadyIssued) continue
    const isReplacement = Boolean(todo.originTodoId)
    const actionable = todo.status === 'ready'
      || (todo.status === 'reviewed' && review?.approved)
    let action = 'waiting'
    if (todo.status === 'ready') action = 'review-old'
    else if (todo.status === 'reviewed' && review?.approved) action = isReplacement ? 'issue-replacement' : 'issue-old'
    items.push({
      type: isReplacement ? 'replacement-todo' : 'todo',
      id: todo.id,
      reviewId: todo.reviewId,
      originTodoId: todo.originTodoId ?? null,
      registration: todo.registration,
      releaseId: todo.releaseId ?? null,
      releaseLabel: todo.releaseLabel,
      status: todo.status,
      actionable,
      action,
      note: todo.history?.at(-1)?.note ?? '',
    })
  }

  // 兜底：直接通过复核表单产生、尚未挂到待办的转来复核。
  for (const review of state.reviews) {
    if (!review.originTodoId || reviewLinkedToTodo.has(review.id)) continue
    if (reportByReview.has(review.id)) continue
    items.push({
      type: 'transferred-review',
      id: review.id,
      reviewId: review.id,
      originTodoId: review.originTodoId,
      registration: review.registration,
      releaseId: review.releaseId ?? null,
      releaseLabel: review.releaseLabel,
      status: review.approved ? 'reviewed' : 'over-limit',
      actionable: Boolean(review.approved),
      action: 'issue-transferred',
      note: `由原目录待办 ${review.originTodoId} 转来的新版复核`,
    })
  }
  return items
}

/**
 * 按原证明核查一份旧签发意见：
 * 报告 ↔ 复核 ↔ 采集记录 的字节、入口、发布指纹必须一致，
 * 且采集记录里逐条资源的实采 transferSize 之和等于台账字节。
 * extraFingerprint 可传入当前页面清单槽重算的指纹做交叉核对。
 */
export function verifyReport(reportId, extraFingerprint = null) {
  const state = readLedger()
  const report = state.reports.find(item => item.id === reportId)
  const checks = []
  const add = (key, label, ok, detail = '') => checks.push({ key, label, ok: Boolean(ok), detail })
  if (!report) return { ok: false, checks: [{ key: 'exists', label: '签发记录存在', ok: false, detail: '未找到该签发报告' }] }

  const review = state.reviews.find(item => item.id === report.reviewId)
  const evidence = state.evidence.find(item => item.id === report.evidenceId)
  add('chain', '报告-复核-采集链路完整', Boolean(review && evidence), review && evidence ? '' : '缺少复核或采集记录')
  if (!review || !evidence) return { ok: false, checks }

  const rowBytes = Array.isArray(evidence.resources)
    ? evidence.resources.reduce((sum, row) => sum + (Number(row.transferred) || 0), 0)
    : null
  add('collected-bytes', '按实采资源字节核对', rowBytes === evidence.transferred, `资源行合计 ${rowBytes} B / 记录 ${evidence.transferred} B`)
  add('report-bytes', '签发字节与采集记录一致', report.transferred === evidence.transferred && review.transferred === evidence.transferred, `报告 ${report.transferred} · 复核 ${review.transferred} · 采集 ${evidence.transferred}`)
  add('entry', '构建入口与原证明一致', report.buildEntry === evidence.buildEntry, `${report.buildEntry} / ${evidence.buildEntry}`)
  add('release', '发布版本归属一致', (report.releaseId ?? null) === (evidence.releaseId ?? null) && (review.releaseId ?? null) === (evidence.releaseId ?? null), `${report.releaseLabel ?? report.releaseId ?? '未登记版本'} / ${evidence.releaseLabel ?? evidence.releaseId ?? '未登记版本'}`)
  if (evidence.manifestFingerprint) {
    add('fingerprint', '清单证明指纹一致', report.manifestFingerprint === evidence.manifestFingerprint && review.manifestFingerprint === evidence.manifestFingerprint, evidence.manifestFingerprint.slice(0, 12))
    if (extraFingerprint) add('live-fingerprint', '与当前留存的发布清单指纹一致（交叉核对）', extraFingerprint === evidence.manifestFingerprint, String(extraFingerprint).slice(0, 12))
  } else {
    add('fingerprint', '清单证明指纹已登记', false, '该旧记录未保存指纹（按字节与入口证明核查）')
  }
  // “按原证明核查”以台账内报告→复核→采集的原始证明链为准；
  // live-fingerprint 是与当前页面清单槽的额外交叉核对，不作为旧证明本身是否成立的判据。
  const coreOk = checks.filter(check => check.key !== 'live-fingerprint').every(check => check.ok)
  return { ok: coreOk, checks }
}

/** 测试/重置用途：清空取证台账。 */
export function resetLedger() {
  localStorage.removeItem(KEY)
}
