import './styles.css';
import { evaluateBinary, signalNames, signalPredicate, truthForSignal } from './metrics.js';

const state = {
  data: null,
  view: 'overview',
  filters: { cohort: 'all', agent: 'all', query: '' },
  threshold: 2,
  selectedSession: null,
  onlyDisagreements: false,
  annotations: JSON.parse(localStorage.getItem('starwheel_annotations') || '{}'),
  savedViews: JSON.parse(localStorage.getItem('starwheel_views') || '[]'),
};

const labels = {
  success: '成功', partial: '部分完成', failed: '失败', abandoned: '中止', unknown: '未知',
  none: '无', rework: '返工', unnecessary_clarification: '无效澄清', skill: 'Skill',
  environment: '环境', agent: 'Agent', agent_routing: '路由', input: '输入', ambiguous: '模糊',
  long_term: '长期', temporary: '临时', high_signal: '高信号', random: '随机巡检', low_activity: '低活跃',
};

const icons = {
  overview: '<path d="M4 13h6V4H4v9Zm0 7h6v-4H4v4Zm10 0h6v-9h-6v9Zm0-16v4h6V4h-6Z"/>',
  signals: '<path d="M4 19V5m0 14h16M7 15l4-5 3 2 5-7"/>',
  sessions: '<path d="M5 4h14v16H5zM8 8h8M8 12h8M8 16h5"/>',
  models: '<path d="M12 3v4m0 10v4M3 12h4m10 0h4M7 7l3 3m4 4 3 3m0-10-3 3m-4 4-3 3"/><circle cx="12" cy="12" r="3"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M5 20h14"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
};
const icon = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${icons[name] || ''}</svg>`;
const escapeHtml = (value) => String(value ?? '').replace(/[&<>'"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[char]));
const pct = (value) => value === null || value === undefined ? '—' : `${Math.round(value * 100)}%`;
const num = (value) => value === null || value === undefined ? '—' : value;
const label = (value) => labels[value] || value || '无';

function filteredSessions() {
  if (!state.data) return [];
  const query = state.filters.query.trim().toLowerCase();
  return state.data.sessions.filter((row) => {
    if (state.filters.cohort !== 'all' && row.cohort !== state.filters.cohort) return false;
    if (state.filters.agent !== 'all' && row.agent !== state.filters.agent) return false;
    if (state.onlyDisagreements) {
      const predicted = row.model_annotation.label === 'interaction_friction';
      const actual = truthForSignal('clarify_ge_2', row);
      if (actual === 'unknown' || predicted === actual) return false;
    }
    if (query && !`${row.session_id} ${row.user_id} ${row.skill || ''} ${row.task_type}`.toLowerCase().includes(query)) return false;
    return true;
  });
}

function signalResults(rows) {
  return Object.keys(signalNames).map((id) => ({
    signal_id: id,
    name: signalNames[id],
    ...evaluateBinary(rows, (row) => signalPredicate(id, row, state.threshold), (row) => truthForSignal(id, row)),
  }));
}

function metricCard(name, value, note, tone = '') {
  return `<article class="metric ${tone}"><span>${name}</span><strong>${value}</strong><small>${note}</small></article>`;
}

function overviewView(rows) {
  const actionable = rows.filter((row) => row.human_labels.actionable).length;
  const friction = rows.filter((row) => ['rework', 'unnecessary_clarification'].includes(row.human_labels.friction)).length;
  const selected = rows.filter((row) => row.existing_rule_hit).length;
  const abstained = rows.filter((row) => row.model_annotation.abstain).length;
  const cohorts = ['high_signal', 'random', 'low_activity'].map((cohort) => {
    const count = rows.filter((row) => row.cohort === cohort).length;
    return `<div class="bar-row"><span>${label(cohort)}</span><div class="bar-track"><i style="width:${rows.length ? count / rows.length * 100 : 0}%"></i></div><b>${count}</b></div>`;
  }).join('');
  return `<section class="page-heading"><div><p class="overline">OBSERVATION / READ ONLY</p><h1>观察总览</h1><p>先看证据覆盖率与有效发现，再看异常数量。所有数字均可下钻。</p></div><span class="data-badge">合成数据 · ${state.data.meta.schema_version}</span></section>
    <div class="metrics-grid">${metricCard('观察样本', rows.length, `${state.onlyDisagreements ? '仅分歧样本' : '当前筛选范围'}`)}${metricCard('人工确认可行动', actionable, `有效发现率 ${pct(rows.length ? actionable / rows.length : null)}`, 'accent')}${metricCard('交互摩擦', friction, '返工与无效澄清', 'warm')}${metricCard('模型拒判', abstained, `拒判率 ${pct(rows.length ? abstained / rows.length : null)}`)}</div>
    <div class="dashboard-grid">
      <article class="panel"><div class="panel-title"><div><span>观察漏斗</span><small>事实、规则与裁决保持分离</small></div></div><div class="funnel">
        <div><span>当前观察样本</span><b>${rows.length}</b></div><div><span>现有规则命中</span><b>${selected}</b></div><div><span>人工确认可行动</span><b>${actionable}</b></div><div><span>模型识别摩擦</span><b>${rows.filter((row) => row.model_annotation.label === 'interaction_friction').length}</b></div>
      </div><p class="panel-note">漏斗仅用于观察，不代表自动进入任何生产队列。</p></article>
      <article class="panel"><div class="panel-title"><div><span>样本分层</span><small>防止只观察重度、高信号用户</small></div></div>${cohorts}<button class="text-button" data-action="random-only">只看随机巡检样本 →</button></article>
    </div>
    <article class="panel table-panel"><div class="panel-title"><div><span>信号有效性速览</span><small>精确率之外，同时关注覆盖与增量</small></div><button class="text-button" data-view="signals">进入信号实验室 →</button></div>${signalTable(rows, false)}</article>`;
}

function signalTable(rows, detailed = true) {
  const results = signalResults(rows);
  return `<div class="table-wrap"><table><thead><tr><th>信号假设</th><th>命中</th><th>精确率</th><th>召回率</th><th>覆盖率</th>${detailed ? '<th>提升度</th><th>未裁决</th>' : ''}</tr></thead><tbody>${results.map((row) => `<tr><td>${row.name}</td><td>${row.selected}</td><td>${pct(row.precision)}</td><td>${pct(row.recall)}</td><td>${pct(row.coverage)}</td>${detailed ? `<td>${num(row.lift)}×</td><td>${row.unjudged}</td>` : ''}</tr>`).join('')}</tbody></table></div>`;
}

function signalsView(rows) {
  const replay = [1, 2, 3, 4].map((threshold) => ({ threshold, ...evaluateBinary(rows, (row) => signalPredicate('clarify_ge_2', row, threshold), (row) => truthForSignal('clarify_ge_2', row)) }));
  return `<section class="page-heading"><div><p class="overline">SIGNAL LAB / BACKTEST</p><h1>信号实验室</h1><p>调整只影响本地历史回放，不会保存为生产配置。</p></div><span class="data-badge">规则版本 signals-v1</span></section>
    <article class="panel"><div class="panel-title"><div><span>信号对照</span><small>未知真值不参与精确率与召回率计算</small></div></div>${signalTable(rows)}</article>
    <div class="dashboard-grid replay-grid"><article class="panel"><div class="panel-title"><div><span>澄清阈值沙盒</span><small>当前：澄清次数 ≥ ${state.threshold}</small></div><output class="threshold-output">${state.threshold}</output></div>
      <label class="range-label" for="threshold">在 1–4 次之间回放</label><input id="threshold" data-action="threshold" type="range" min="1" max="4" step="1" value="${state.threshold}" />
      <div class="replay-stats">${metricCard('命中样本', replay[state.threshold - 1].selected, '历史回放')}${metricCard('精确率', pct(replay[state.threshold - 1].precision), 'TP / TP+FP', 'accent')}${metricCard('审核覆盖', pct(replay[state.threshold - 1].coverage), '命中 / 全部')}</div>
    </article><article class="panel"><div class="panel-title"><div><span>阈值对照</span><small>不是越高越好，需看审核成本</small></div></div><div class="threshold-list">${replay.map((item) => `<button data-threshold="${item.threshold}" class="${item.threshold === state.threshold ? 'active' : ''}"><span>≥ ${item.threshold} 次</span><span>精确率 ${pct(item.precision)}</span><span>命中 ${item.selected}</span></button>`).join('')}</div></article></div>`;
}

function sessionList(rows) {
  if (!rows.length) return '<div class="empty"><strong>没有匹配样本</strong><p>清除筛选或关闭“仅看分歧”后再试。</p><button class="secondary-button" data-action="clear-filters">清除筛选</button></div>';
  return `<div class="session-list">${rows.map((row) => {
    const annotation = state.annotations[row.session_id];
    return `<button class="session-row" data-session="${row.session_id}"><span class="session-main"><b>${row.session_id}</b><small>${row.user_id} · ${row.agent} · ${row.skill || '无 Skill'}</small></span><span class="tag">${label(row.cohort)}</span><span class="outcome ${row.human_labels.task_outcome}">${label(row.human_labels.task_outcome)}</span><span class="annotation-state">${annotation ? `已标注：${label(annotation)}` : '待观察'}</span><span aria-hidden="true">→</span></button>`;
  }).join('')}</div>`;
}

function sessionsView(rows) {
  return `<section class="page-heading"><div><p class="overline">EVIDENCE / ANNOTATION</p><h1>会话证据浏览器</h1><p>沿时间轴核对现有规则、模型标签与人工真值。</p></div><button class="secondary-button ${state.onlyDisagreements ? 'selected' : ''}" data-action="toggle-disagreements">${state.onlyDisagreements ? '显示全部样本' : '仅看模型分歧'}</button></section>
    <div class="legend"><span><i class="dot fact"></i>原始事件</span><span><i class="dot model"></i>模型推断</span><span><i class="dot human"></i>人工标签</span></div><article class="panel">${sessionList(rows)}</article>`;
}

function modelsView(rows) {
  const result = evaluateBinary(rows, (row) => row.model_annotation.label === 'interaction_friction', (row) => truthForSignal('clarify_ge_2', row));
  const cells = [['TP', result.tp], ['FP', result.fp], ['FN', result.fn], ['TN', result.tn]];
  return `<section class="page-heading"><div><p class="overline">MODEL / TAXONOMY</p><h1>LLM 分类工作台</h1><p>对比模型与人工标签，重点检查误报、漏报、拒判和证据缺失。</p></div><span class="data-badge">taxonomy-v1 · mock-v1</span></section>
    <div class="metrics-grid">${metricCard('分类精确率', pct(result.precision), '交互摩擦任务', 'accent')}${metricCard('分类召回率', pct(result.recall), '未知真值已排除')}${metricCard('未裁决样本', result.unjudged, '不强行计入负样本')}${metricCard('证据校验', '100%', 'mock 输出均通过 event_id 校验')}</div>
    <div class="dashboard-grid"><article class="panel"><div class="panel-title"><div><span>混淆矩阵</span><small>deterministic-mock / mock-v1</small></div></div><div class="matrix">${cells.map(([name, value]) => `<div class="matrix-cell ${name.toLowerCase()}"><span>${name}</span><strong>${value}</strong></div>`).join('')}</div><p class="panel-note">参考实现默认使用确定性的、故意不完美的 mock 分类器；远程模型适配器默认不调用。</p></article>
    <article class="panel"><div class="panel-title"><div><span>分类原则</span><small>先事实，后诊断，再行动</small></div></div><ol class="principles"><li><b>证据绑定</b><span>每个非拒判标签必须引用真实 event_id。</span></li><li><b>允许拒判</b><span>unknown 是合法结果，不强迫模型猜测。</span></li><li><b>版本可复现</b><span>保留模型、提示词与分类体系版本。</span></li></ol><button class="primary-button" data-action="show-disagreements">查看分歧样本</button></article></div>`;
}

function evidenceDrawer() {
  const row = state.data?.sessions.find((item) => item.session_id === state.selectedSession);
  if (!row) return '';
  const model = row.model_annotation;
  const annotation = state.annotations[row.session_id] || '';
  return `<div class="drawer-backdrop" data-action="close-drawer"></div><aside class="drawer" role="dialog" aria-modal="true" aria-labelledby="drawer-title"><div class="drawer-header"><div><small>证据血缘</small><h2 id="drawer-title">${row.session_id}</h2></div><button class="icon-button" data-action="close-drawer" aria-label="关闭证据面板">${icon('close')}</button></div>
    <div class="drawer-body"><div class="lineage"><span>${row.started_at.slice(0, 10)}</span><span>${row.agent}</span><span>${row.skill_version}</span><span>observatory-v1</span></div>
    <h3>事件时间轴</h3><div class="timeline">${row.events.map((event) => `<div class="event"><i></i><div><small>${event.event_id} · ${event.kind}</small><p>${escapeHtml(event.text)}</p></div></div>`).join('')}</div>
    <h3>判断分层</h3><div class="judgement"><div><span>人工结果</span><b>${label(row.human_labels.task_outcome)}</b></div><div><span>人工摩擦</span><b>${label(row.human_labels.friction)}</b></div><div><span>人工归因</span><b>${label(row.human_labels.attribution)}</b></div></div>
    <div class="model-card"><small>MODEL ANNOTATION · ${model.prompt_version}</small><b>${model.label} / ${label(model.subtype)}</b><p>置信度 ${Math.round(model.confidence * 100)}% · ${model.abstain ? '已拒判' : '证据已绑定'}</p>${model.evidence_refs.map((ref) => `<code>${ref.event_id}</code>`).join('')}</div>
    <h3>本地观察标注</h3><p class="panel-note">仅保存在当前浏览器 localStorage，不回写任何平台数据。</p><div class="annotation-actions">${['correct', 'incorrect', 'unknown'].map((value) => `<button class="${annotation === value ? 'selected' : ''}" data-annotate="${value}" data-session-id="${row.session_id}">${value === 'correct' ? '判断可靠' : value === 'incorrect' ? '判断有误' : '仍不确定'}</button>`).join('')}</div>
    </div></aside>`;
}

function render() {
  const rows = filteredSessions();
  const agents = [...new Set(state.data.sessions.map((row) => row.agent))];
  const views = { overview: overviewView, signals: signalsView, sessions: sessionsView, models: modelsView };
  document.querySelector('#app').innerHTML = `<div class="app-shell"><aside class="sidebar"><div class="brand"><span class="brand-mark">S</span><div><b>星轮</b><small>外挂观察台</small></div></div><nav aria-label="主导航">${[['overview', '观察总览'], ['signals', '信号实验室'], ['sessions', '会话证据'], ['models', 'LLM 分类']].map(([view, text]) => `<button class="nav-item ${state.view === view ? 'active' : ''}" data-view="${view}">${icon(view)}<span>${text}</span></button>`).join('')}</nav><div class="sidebar-note"><b>只读实验模式</b><p>无生产锁、无候选写回、无自动修复。所有内容均为 mock。</p></div></aside>
    <main><header class="topbar"><div class="filters"><label>样本层<select data-filter="cohort"><option value="all">全部样本</option>${['high_signal', 'random', 'low_activity'].map((value) => `<option value="${value}" ${state.filters.cohort === value ? 'selected' : ''}>${label(value)}</option>`).join('')}</select></label><label>Agent<select data-filter="agent"><option value="all">全部 Agent</option>${agents.map((value) => `<option value="${value}" ${state.filters.agent === value ? 'selected' : ''}>${value}</option>`).join('')}</select></label><label class="search-label">检索<input data-filter="query" value="${escapeHtml(state.filters.query)}" placeholder="会话、用户或 Skill" /></label></div><div class="top-actions"><button class="secondary-button" data-action="save-view">保存视图</button><button class="primary-button" data-action="export">${icon('download')}导出当前视图</button></div></header>
    ${state.savedViews.length ? `<div class="saved-views"><label>已存视图 <select data-action="load-view"><option value="">选择本地视图</option>${state.savedViews.map((view, index) => `<option value="${index}">${escapeHtml(view.name)}</option>`).join('')}</select></label><span>当前 ${rows.length} 条样本</span></div>` : ''}
    <div class="content">${views[state.view](rows)}</div></main></div>${evidenceDrawer()}<div id="toast" role="status" aria-live="polite"></div>`;
}

function toast(message) {
  const element = document.querySelector('#toast');
  element.textContent = message;
  element.classList.add('visible');
  setTimeout(() => element.classList.remove('visible'), 2200);
}

function download(name, payload) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  URL.revokeObjectURL(url);
}

async function init() {
  try {
    const response = await fetch('/data/dashboard_data.json');
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    state.data = await response.json();
    render();
  } catch (error) {
    document.querySelector('#app').innerHTML = `<main class="fatal"><h1>观察数据加载失败</h1><p>先运行 <code>python build_observations.py</code> 生成合成快照。</p><pre>${escapeHtml(error.message)}</pre><button class="primary-button" onclick="location.reload()">重新加载</button></main>`;
  }
}

document.addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button || !state.data) return;
  if (button.dataset.view) { state.view = button.dataset.view; render(); }
  if (button.dataset.session) { state.selectedSession = button.dataset.session; render(); }
  if (button.dataset.threshold) { state.threshold = Number(button.dataset.threshold); render(); }
  if (button.dataset.annotate) {
    state.annotations[button.dataset.sessionId] = button.dataset.annotate;
    localStorage.setItem('starwheel_annotations', JSON.stringify(state.annotations));
    render(); toast('标注已保存在本地浏览器');
  }
  const action = button.dataset.action;
  if (action === 'close-drawer') { state.selectedSession = null; render(); }
  if (action === 'random-only') { state.filters.cohort = 'random'; state.view = 'sessions'; render(); }
  if (action === 'toggle-disagreements') { state.onlyDisagreements = !state.onlyDisagreements; render(); }
  if (action === 'show-disagreements') { state.onlyDisagreements = true; state.view = 'sessions'; render(); }
  if (action === 'clear-filters') { state.filters = { cohort: 'all', agent: 'all', query: '' }; state.onlyDisagreements = false; render(); }
  if (action === 'threshold') return;
  if (action === 'export') { download('starwheel_observation_view.json', { mock: true, filters: state.filters, sessions: filteredSessions() }); toast('当前视图已导出'); }
  if (action === 'save-view') {
    state.savedViews.push({ name: `视图 ${state.savedViews.length + 1} · ${state.view}`, filters: { ...state.filters }, view: state.view });
    localStorage.setItem('starwheel_views', JSON.stringify(state.savedViews)); render(); toast('筛选视图已保存在本地');
  }
});

document.addEventListener('change', (event) => {
  const control = event.target;
  if (control.dataset.filter) { state.filters[control.dataset.filter] = control.value; render(); }
  if (control.dataset.action === 'load-view' && control.value !== '') {
    const saved = state.savedViews[Number(control.value)];
    state.filters = { ...saved.filters }; state.view = saved.view; render();
  }
});

document.addEventListener('input', (event) => {
  if (event.target.dataset.action === 'threshold') { state.threshold = Number(event.target.value); render(); }
  if (event.target.dataset.filter === 'query') { state.filters.query = event.target.value; }
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && event.target.dataset.filter === 'query') render();
  if (event.key === 'Escape' && state.selectedSession) { state.selectedSession = null; render(); }
});

init();
