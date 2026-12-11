import './style.css'
import {
  attachTodoReviewForEvidence,
  attachTodoReport,
  createCatalogTodo,
  findLatestCatalogueEvidence,
  issueCatalogTodoReport,
  listHandoverItems,
  publishReport,
  readLedger,
  reviewBudget,
  reviewCatalogTodo,
  saveEvidence,
  supersedeCatalogTodo,
  verifyReport,
} from './ledger.js'
import { runCapture } from './forensics.js'
import { RELEASES, DEFAULT_RELEASE_ID, getRelease, getOtherRelease } from './releases.js'
import { manifestStore, readDetailManifest, getReleaseProof } from './targets/build-material.js'
import { annotateResources, DIFF_LABELS, filterResources, diffManifests } from './manifest-diff.js'

const captureForm = document.querySelector('#capture-form')
const evidenceSelect = document.querySelector('#evidence-select')
const reviewSelect = document.querySelector('#review-select')
const reportList = document.querySelector('#report-list')
const releaseSelect = document.querySelector('#release-select')
const releaseStatus = document.querySelector('#release-status')
const detailOpenStatus = document.querySelector('#detail-open-status')
const todoList = document.querySelector('#todo-list')
const handoverStatus = document.querySelector('#handover-status')
const verifyStatus = document.querySelector('#verify-status')
const catalogFilter = document.querySelector('#catalog-filter')
const catalogDiffOnly = document.querySelector('#catalog-diff-only')
const catalogCount = document.querySelector('#catalog-count')
const catalogTbody = document.querySelector('#catalog-resource-table tbody')
const diffResourceList = document.querySelector('#diff-resource-list')
const manifestDiffSummary = document.querySelector('#manifest-diff-summary')
const limitInput = document.querySelector('#limit')

function setStatus(id, message) {
  document.getElementById(id).textContent = message
}

function textItems(element, labels) {
  element.replaceChildren(...labels.map(label => {
    const item = document.createElement('li')
    item.textContent = label
    return item
  }))
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[char]))
}

// ===== 发布版本选择 =====

function initReleaseSelect() {
  releaseSelect.replaceChildren(...RELEASES.map(release => new Option(`${release.label}（v${release.version}）`, release.id)))
  releaseSelect.value = DEFAULT_RELEASE_ID
}

function currentReleaseId() {
  return releaseSelect.value || DEFAULT_RELEASE_ID
}

function renderReleaseStatus() {
  const release = getRelease(currentReleaseId())
  const proof = getReleaseProof(release.id)
  const parts = [`${release.label} v${release.version}`, `清单地址 ${release.manifestPath}`]
  if (proof.status === 'ready') {
    parts.push(`已缓存（请求 ${proof.requests} 次，指纹 ${String(proof.fingerprint).slice(0, 12)}…）`)
  } else if (proof.status === 'loading') {
    parts.push(`清单读取中…（本版本已发起 ${proof.requests} 次请求，同版本操作共享）`)
  } else if (proof.status === 'error') {
    parts.push(`读取失败：${proof.status}`)
  } else {
    parts.push('尚未读取（打开详情或切换版本时读取，成功后同版本不再重复传输）')
  }
  releaseStatus.textContent = parts.join(' · ')
}

let catalogRenderQueued = false
function scheduleCatalogRender() {
  if (catalogRenderQueued) return
  catalogRenderQueued = true
  queueMicrotask(() => {
    catalogRenderQueued = false
    renderCatalogPanel()
    renderReleaseStatus()
  })
}

manifestStore.subscribe(event => {
  if (!event || event.key === '*') return
  scheduleCatalogRender()
})

async function ensureCatalogPanel() {
  const releaseId = currentReleaseId()
  try {
    await readDetailManifest(releaseId)
  } catch (error) {
    manifestDiffSummary.textContent = `当前发布清单读取失败：${error.message}`
  }
  renderCatalogPanel()
  renderReleaseStatus()
}

function renderCatalogPanel() {
  const releaseId = currentReleaseId()
  const release = getRelease(releaseId)
  const slot = manifestStore.peek(releaseId)
  const other = getOtherRelease(releaseId)
  const otherSlot = manifestStore.peek(other.id)

  if (!slot?.manifest) {
    manifestDiffSummary.textContent = `${release.label}清单尚未读取；打开该版本图谱/目录详情，或点击“重新读取该版本清单”后，这里按清单顺序列出全部资源。`
    diffResourceList.replaceChildren()
    catalogTbody.replaceChildren()
    catalogCount.textContent = ''
    return
  }

  const comparisonManifest = otherSlot?.manifest ?? null
  const resources = annotateResources(slot.manifest, comparisonManifest)
  const diff = comparisonManifest ? diffManifests(comparisonManifest, slot.manifest) : null

  if (diff) {
    manifestDiffSummary.textContent = [
      `${release.label}相对${other.label}：新增 ${diff.added.length} 项`,
      `变更 ${diff.changed.length} 项`,
      `移除 ${diff.removed.length} 项`,
      `（清单资源 ${diff.baseCount} → ${diff.targetCount}）`,
    ].join('，')
  } else if (otherSlot?.status === 'loading') {
    manifestDiffSummary.textContent = `${release.label}清单已读取，共 ${resources.length} 项资源；${other.label}清单响应尚未返回，差异待旧清单到达后自动补全（迟到的旧清单不会覆盖当前版本材料）。`
  } else {
    manifestDiffSummary.textContent = `${release.label}清单已读取，共 ${resources.length} 项资源；${other.label}清单尚未读取，切换到该版本后可核对差异。`
  }

  // 差异资源 chips：让“新版清单里有差异的资源”直接可见、可点选过滤。
  diffResourceList.replaceChildren()
  const diffEntries = []
  if (diff) {
    for (const item of diff.added) diffEntries.push({ label: `新增 ${item.name}`, kind: 'added' })
    for (const item of diff.changed) diffEntries.push({ label: `变更 ${item.name}（原 ${item.previousName}）`, kind: 'changed' })
    for (const item of diff.removed) diffEntries.push({ label: `移除 ${item.name}`, kind: 'removed' })
  }
  for (const entry of diffEntries.slice(0, 40)) {
    const chip = document.createElement('button')
    chip.type = 'button'
    chip.className = `diff-chip diff-${entry.kind}`
    chip.textContent = entry.label
    chip.addEventListener('click', () => {
      catalogDiffOnly.checked = true
      catalogFilter.value = entry.label.split(' ').pop() || entry.label
      renderCatalogTable()
    })
    diffResourceList.append(chip)
  }
  if (diffEntries.length === 0 && diff) {
    const none = document.createElement('span')
    none.className = 'diff-empty'
    none.textContent = '两份清单资源一致，没有差异项。'
    diffResourceList.append(none)
  }

  renderCatalogTable(resources)
}

function renderCatalogTable(precomputedResources) {
  const releaseId = currentReleaseId()
  const slot = manifestStore.peek(releaseId)
  if (!slot?.manifest) {
    catalogTbody.replaceChildren()
    catalogCount.textContent = ''
    return
  }
  const other = getOtherRelease(releaseId)
  const comparisonManifest = manifestStore.peek(other.id)?.manifest ?? null
  const all = precomputedResources ?? annotateResources(slot.manifest, comparisonManifest)
  const shown = filterResources(all, catalogFilter.value, { diffOnly: catalogDiffOnly.checked })

  catalogTbody.replaceChildren(...shown.map(resource => {
    const tr = document.createElement('tr')
    tr.className = `catalog-row diff-${resource.diff}`
    tr.dataset.resource = resource.name
    const badge = DIFF_LABELS[resource.diff] ?? ''
    tr.innerHTML = `
      <td>${escapeHtml(resource.name)}${resource.previousName ? `<div class="muted">原：${escapeHtml(resource.previousName)}</div>` : ''}</td>
      <td>${escapeHtml(resource.kind)}</td>
      <td class="muted">${escapeHtml(resource.ownerKey)}</td>
      <td><span class="diff-badge diff-${resource.diff}">${escapeHtml(badge)}</span></td>
    `
    return tr
  }))
  catalogCount.textContent = `显示 ${shown.length} / ${all.length} 项（按清单顺序）`
}

catalogFilter.addEventListener('input', () => renderCatalogTable())
catalogDiffOnly.addEventListener('change', () => renderCatalogTable())

document.querySelector('#release-form').addEventListener('submit', event => event.preventDefault())
releaseSelect.addEventListener('change', () => {
  renderReleaseStatus()
  ensureCatalogPanel()
})
document.querySelector('#release-refresh').addEventListener('click', async () => {
  const releaseId = currentReleaseId()
  releaseStatus.textContent = `正在重新读取${getRelease(releaseId).label}清单…`
  try {
    await readDetailManifest(releaseId, { force: true })
    renderCatalogPanel()
    renderReleaseStatus()
  } catch (error) {
    releaseStatus.textContent = error.message
  }
})

// ===== 采集记录反射 =====

function reflectEvidence() {
  const record = readLedger().evidence.find(item => item.id === evidenceSelect.value)
  const result = document.querySelector('#result')
  const body = document.querySelector('#resources')
  body.replaceChildren()
  result.replaceChildren()
  if (!record) return

  const title = document.createElement('strong')
  title.textContent = `${record.registration} · ${record.label} · ${record.transferred} B${record.releaseLabel ? ` · ${record.releaseLabel}` : ''}`
  const facts = document.createElement('ul')
  textItems(facts, record.facts)
  result.append(title, facts)

  for (const resource of record.resources) {
    const row = body.insertRow()
    const path = new URL(resource.url).pathname
    const values = [path, resource.initiator, resource.started, resource.ended, resource.transferred, resource.body]
    for (const value of values) row.insertCell().textContent = value
  }
}

function issuedReviewIds(state) {
  return new Set(state.reports.map(report => report.reviewId))
}

function loadSelections(evidenceId = evidenceSelect.value, reviewId = reviewSelect.value) {
  const state = readLedger()
  evidenceSelect.replaceChildren(...state.evidence.map(item => new Option(
    `${item.registration} · ${item.label} · ${item.transferred} B${item.releaseLabel ? ` · ${item.releaseLabel}` : ''}`,
    item.id,
  )))
  const issued = issuedReviewIds(state)
  reviewSelect.replaceChildren(...state.reviews.map(item => new Option(
    `${item.registration} · ${item.target} · ${item.approved ? '已通过' : '超限'}${item.releaseLabel ? ` · ${item.releaseLabel}` : ''}${issued.has(item.id) ? ' · 已签发' : ''}`,
    item.id,
  )))
  if (state.evidence.some(item => item.id === evidenceId)) evidenceSelect.value = evidenceId
  if (state.reviews.some(item => item.id === reviewId)) reviewSelect.value = reviewId
  reflectEvidence()
  renderReviewList(state)
  renderReportList(state)
  renderTodoPanel(state)
  renderHandoverStatus(state)
}

function renderReviewList(state = readLedger()) {
  textItems(document.querySelector('#reviews'), state.reviews.map(
    item => `${item.registration} · ${item.target} · ${item.transferred} / ${item.limit} B · ${item.approved ? '通过' : '超限'}${item.releaseLabel ? ` · ${item.releaseLabel}` : ''}${issuedReviewIds(state).has(item.id) ? ' · 已签发' : ''}`,
  ))
}

function renderReportList(state = readLedger()) {
  reportList.replaceChildren(...state.reports.map(item => {
    const li = document.createElement('li')
    const line = document.createElement('span')
    line.className = 'report-line'
    line.textContent = `${item.registration} · ${item.target} · ${item.transferred} B · 签发编号 ${item.id}${item.releaseLabel ? ` · ${item.releaseLabel}` : ''}${item.originTodoId ? ' · 由目录待办转来' : ''}`
    const verify = document.createElement('button')
    verify.type = 'button'
    verify.className = 'verify-report'
    verify.dataset.verifyReport = item.id
    verify.textContent = '按原证明核查'
    li.append(line, verify)
    return li
  }))
}

reportList.addEventListener('click', event => {
  const button = event.target.closest('button[data-verify-report]')
  if (!button) return
  const reportId = button.dataset.verifyReport
  const report = readLedger().reports.find(item => item.id === reportId)
  const extra = report?.releaseId ? getReleaseProof(report.releaseId).fingerprint : null
  const result = verifyReport(reportId, extra)
  verifyStatus.replaceChildren()
  const heading = document.createElement('strong')
  heading.textContent = result.ok ? `核查通过：签发 ${reportId} 的原证明一致` : `核查发现问题：签发 ${reportId}`
  heading.className = result.ok ? 'verify-ok' : 'verify-bad'
  const ul = document.createElement('ul')
  for (const check of result.checks) {
    const li = document.createElement('li')
    li.className = check.ok ? 'check-ok' : 'check-bad'
    li.textContent = `${check.ok ? '✓' : '✗'} ${check.label}${check.detail ? `（${check.detail}）` : ''}`
    ul.append(li)
  }
  verifyStatus.append(heading, ul)
})

// ===== 目录待办 / 交班 =====

const TODO_STATUS_TEXT = {
  waiting: '等待共同的旧清单返回',
  failed: '清单读取失败',
  ready: '完整证据已取得，可按原记录复核',
  reviewed: '旧版复核已完成，可签发',
  issued: '已按原记录签发',
  'closed-superseded': '旧待办已结束（新版材料另立复核接续）',
}

function renderTodoPanel(state = readLedger()) {
  const todos = state.todos.filter(todo => todo.kind === 'catalogue')
  todoList.replaceChildren()
  if (todos.length === 0) {
    const empty = document.createElement('li')
    empty.className = 'todo-empty'
    empty.textContent = '还没有资源目录待办：打开资源目录详情后，这里会按登记编号列出原目录事项与办理状态。'
    todoList.append(empty)
    return
  }
  for (const todo of todos) {
    const li = document.createElement('li')
    li.className = `todo-item todo-status-${todo.status}`
    li.dataset.todoId = todo.id

    const head = document.createElement('div')
    head.className = 'todo-head'
    const title = document.createElement('strong')
    title.textContent = `${todo.registration} · 资源目录 · ${todo.releaseLabel ?? todo.releaseId ?? '未绑定版本'}`
    const status = document.createElement('span')
    status.className = `todo-badge badge-${todo.status}`
    status.textContent = TODO_STATUS_TEXT[todo.status] ?? todo.status
    head.append(title, status)

    const meta = document.createElement('div')
    meta.className = 'todo-meta muted'
    const lastNote = todo.history?.at(-1)?.note ?? ''
    meta.textContent = `待办编号 ${todo.id}${todo.reviewId ? ` · 复核 ${todo.reviewId}` : ''}${todo.reportId ? ` · 报告 ${todo.reportId}` : ''}${todo.supersededByReviewId ? ` · 接续复核 ${todo.supersededByReviewId}` : ''}${lastNote ? ` · ${lastNote}` : ''}`

    const actions = document.createElement('div')
    actions.className = 'todo-actions'
    const limit = Number(limitInput.value) || 12000

    if (todo.status === 'ready') {
      const reviewOld = document.createElement('button')
      reviewOld.type = 'button'
      reviewOld.dataset.todoAction = 'review-old'
      reviewOld.dataset.todoId = todo.id
      reviewOld.textContent = '按原记录完成旧版复核'
      actions.append(reviewOld)

      const supersede = document.createElement('button')
      supersede.type = 'button'
      supersede.className = 'secondary-action'
      supersede.dataset.todoAction = 'supersede-new'
      supersede.dataset.todoId = todo.id
      supersede.textContent = '用新版材料另立目录复核并结束旧待办'
      actions.append(supersede)
    }

    if (todo.status === 'reviewed') {
      const review = state.reviews.find(item => item.id === todo.reviewId)
      const existingReport = state.reports.find(item => item.reviewId === todo.reviewId)
      if (existingReport) {
        const verify = document.createElement('button')
        verify.type = 'button'
        verify.className = 'verify-report'
        verify.dataset.verifyReport = existingReport.id
        verify.textContent = '核查签发原证明'
        actions.append(verify)
      } else if (review?.approved) {
        const issue = document.createElement('button')
        issue.type = 'button'
        issue.dataset.todoAction = todo.originTodoId ? 'issue-replacement' : 'issue-old'
        issue.dataset.todoId = todo.id
        issue.textContent = todo.originTodoId ? '签发新版接续报告' : '签发旧版报告（原记录）'
        actions.append(issue)
      } else {
        const warn = document.createElement('span')
        warn.className = 'check-bad'
        warn.textContent = '复核超过传输上限，不能签发；可调整上限后重新复核。'
        actions.append(warn)
        const reReview = document.createElement('button')
        reReview.type = 'button'
        reReview.dataset.todoAction = 'review-old'
        reReview.dataset.todoId = todo.id
        reReview.textContent = '重新按原记录复核'
        actions.append(reReview)
      }
      if (!todo.originTodoId && !existingReport) {
        const supersede = document.createElement('button')
        supersede.type = 'button'
        supersede.className = 'secondary-action'
        supersede.dataset.todoAction = 'supersede-new'
        supersede.dataset.todoId = todo.id
        supersede.textContent = '改用新版材料另立复核并结束旧待办'
        actions.append(supersede)
      }
    }

    if (todo.status === 'issued' && todo.reportId) {
      const verify = document.createElement('button')
      verify.type = 'button'
      verify.className = 'verify-report'
      verify.dataset.verifyReport = todo.reportId
      verify.textContent = '核查旧签发意见原证明'
      actions.append(verify)
    }

    if (todo.status === 'closed-superseded') {
      const note = document.createElement('span')
      note.className = 'check-ok'
      note.textContent = '旧目录待办已明确结束；请沿接续的新版复核办理，不能再使用本旧待办签发。'
      actions.append(note)
    }

    if (todo.status === 'waiting') {
      const waiting = document.createElement('span')
      waiting.className = 'muted'
      waiting.textContent = '目录正在等待与图谱共用的旧清单响应；清单到达后会自动保存完整证据。'
      actions.append(waiting)
    }

    li.append(head, meta, actions)
    todoList.append(li)
  }
}

let handoverNotice = null
function renderHandoverStatus(state = readLedger()) {
  const items = listHandoverItems()
  const actionable = items.filter(item => item.actionable)
  const graphReviews = state.reviews.filter(item => item.target === 'graph')
  const graphReports = state.reports.filter(item => item.target === 'graph')
  const graphNote = `已领取的旧版图谱预算复核 ${graphReviews.length} 笔、图谱签发 ${graphReports.length} 份，资格独立保留，不受目录待办结束/转交影响。`
  const summary = actionable.length === 0
    ? `接班人交接：当前原目录没有仍有资格办理的事项（旧待办均已签发或已由新版复核明确接续）。${graphNote}`
    : `接班人交接：从原目录可查到仍有资格办理 ${actionable.length} 笔 —— ${actionable.map(item => {
        const verb = item.action === 'review-old' ? '可按原记录复核'
          : item.action === 'issue-old' ? '可签发旧版报告'
          : item.action === 'issue-replacement' ? '可签发新版接续报告'
          : '可签发转来的新版报告'
        return `${item.registration}（${item.releaseLabel ?? '未绑定版本'}，${verb}）`
      }).join('；')}。旧目录待办与由它转来的复核不会同时可签发。${graphNote}`
  handoverStatus.replaceChildren()
  const summaryLine = document.createElement('span')
  summaryLine.textContent = summary
  handoverStatus.append(summaryLine)
  if (handoverNotice) {
    const notice = document.createElement('span')
    notice.className = handoverNotice.bad ? 'handover-bad' : 'handover-ok'
    notice.textContent = ` ${handoverNotice.text}`
    handoverStatus.append(notice)
  }
}

function setHandoverMessage(message, bad = false) {
  handoverNotice = { text: message, bad }
  renderHandoverStatus()
}

todoList.addEventListener('click', async event => {
  const actionButton = event.target.closest('button[data-todo-action]')
  if (!actionButton) return
  const { todoAction: action, todoId } = actionButton.dataset
  const limit = Number(limitInput.value)
  try {
    if (action === 'review-old') {
      const review = reviewCatalogTodo(todoId, limit)
      loadSelections()
      setHandoverMessage(`已按原记录完成旧版复核：${review.id}（${review.approved ? '通过' : '超限'}）`)
    } else if (action === 'issue-old' || action === 'issue-replacement') {
      const report = issueCatalogTodoReport(todoId)
      loadSelections()
      setHandoverMessage(action === 'issue-replacement'
        ? `新版接续报告已签发：${report.id}`
        : `旧版报告已按原记录签发：${report.id}`)
    } else if (action === 'supersede-new') {
      const todo = readLedger().todos.find(item => item.id === todoId)
      let evidenceId = evidenceSelect.value
      const selectedEvidence = readLedger().evidence.find(item => item.id === evidenceId)
      if (!selectedEvidence || selectedEvidence.target !== 'catalogue' || selectedEvidence.releaseId === todo?.releaseId) {
        const latest = findLatestCatalogueEvidence(todo?.releaseId)
        evidenceId = latest?.id ?? evidenceId
      }
      if (!evidenceId) throw new Error('尚未取得新版资源目录证据，请先切换到新版发布并打开资源目录详情')
      const { newReview, replacementTodo } = supersedeCatalogTodo(todoId, evidenceId, limit)
      loadSelections(newReview.evidenceId, newReview.id)
      setHandoverMessage(`已用新版全套材料另立目录复核 ${newReview.id}，旧目录待办已明确结束；接续待办 ${replacementTodo.id} 为接班人唯一可办项。`)
    }
  } catch (error) {
    setHandoverMessage('无法办理：' + error.message, true)
  }
})

// ===== 采集表单 =====

captureForm.addEventListener('submit', async event => {
  event.preventDefault()
  const button = captureForm.querySelector('button')
  button.disabled = true
  setStatus('capture-status', '正在采集所选入口…')
  try {
    const input = new FormData(captureForm)
    const registration = input.get('registration').trim()
    const target = input.get('target')
    if (!registration) throw new Error('登记编号不能为空')
    const detail = input.has('detail')
    const { record } = await runCapture({ target, registration, detail, releaseId: currentReleaseId() })
    loadSelections(record.id)
    renderCatalogPanel()
    setStatus('capture-status', `已保存 ${record.resources.length} 条资源请求`)
  } catch (error) {
    setStatus('capture-status', error.message)
  } finally {
    button.disabled = false
  }
})

// ===== 同次观察的详情快捷按钮（可并发，共享清单存储） =====

async function openDetail(target, button) {
  button.disabled = true
  const original = button.textContent
  button.textContent = `${original}…`
  detailOpenStatus.textContent = `正在打开${target === 'graph' ? '图谱' : '资源目录'}详情（发布：${getRelease(currentReleaseId()).label}）…`
  try {
    const registration = document.querySelector('#registration').value.trim() || `${target.toUpperCase()}-DETAIL`
    const { record } = await runCapture({ target, registration, detail: true, releaseId: currentReleaseId() })
    loadSelections(record.id)
    renderCatalogPanel()
    detailOpenStatus.textContent = `已打开${record.label}详情并保存证据 ${record.id}：本次观察记录 ${record.resources.length} 条资源请求，清单传输 ${record.manifestRequests ?? '?'} 次请求槽位。`
  } catch (error) {
    detailOpenStatus.textContent = '详情打开失败：' + error.message
  } finally {
    button.disabled = false
    button.textContent = original
  }
}

document.querySelector('#open-graph-detail').addEventListener('click', event => openDetail('graph', event.currentTarget))
document.querySelector('#open-catalogue-detail').addEventListener('click', event => openDetail('catalogue', event.currentTarget))

// ===== 预算复核 / 签发表单 =====

document.querySelector('#review-form').addEventListener('submit', event => {
  event.preventDefault()
  try {
    const reviewed = reviewBudget(evidenceSelect.value, Number(limitInput.value))
    attachTodoReviewForEvidence(reviewed.evidenceId, reviewed.id)
    loadSelections(reviewed.evidenceId, reviewed.id)
    setStatus('review-status', reviewed.approved ? '预算复核通过' : '超过传输上限')
  } catch (error) {
    setStatus('review-status', error.message)
  }
})

document.querySelector('#publish-form').addEventListener('submit', event => {
  event.preventDefault()
  try {
    const reviewId = reviewSelect.value
    const report = publishReport(reviewId)
    attachTodoReport(reviewId, report.id)
    loadSelections()
    setStatus('publish-status', `已签发审计报告 ${report.id}`)
  } catch (error) {
    setStatus('publish-status', error.message)
  }
})

evidenceSelect.addEventListener('change', reflectEvidence)

// 台账写入（含清单返回前创建的等待中待办）即时刷新交班面板。
window.addEventListener('audit-ledger-change', () => {
  renderTodoPanel()
  renderHandoverStatus()
})

// ===== 对外调试/自动化接口（场景脚本可直接驱动核心语义） =====

window.auditForensics = {
  RELEASES,
  getReleaseId: currentReleaseId,
  setRelease(id) {
    releaseSelect.value = id
    releaseSelect.dispatchEvent(new Event('change'))
  },
  openDetail: target => openDetail(target, document.querySelector(target === 'graph' ? '#open-graph-detail' : '#open-catalogue-detail')),
  runCapture,
  store: manifestStore,
  readLedger,
  loadSelections,
  renderCatalogPanel,
  listHandoverItems,
  verifyReport,
  actions: {
    saveEvidence,
    reviewBudget,
    publishReport,
    createCatalogTodo,
    reviewCatalogTodo,
    issueCatalogTodoReport,
    supersedeCatalogTodo,
    attachTodoReviewForEvidence,
    findLatestCatalogueEvidence,
  },
}

// ===== 初始化 =====

initReleaseSelect()
renderReleaseStatus()
loadSelections()
renderCatalogPanel()
