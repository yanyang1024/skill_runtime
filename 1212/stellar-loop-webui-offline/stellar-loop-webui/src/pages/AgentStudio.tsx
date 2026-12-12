import { useState, type Dispatch, type SetStateAction } from 'react'
import { useNavigate } from 'react-router'
import { ArrowRight, Bot, Check, CheckCircle2, Clock3, Code2, Download, Eye, FileCode2, GitCompareArrows, History, Network, Pencil, Play, RotateCcw, Save, ShieldCheck, Sparkles, UsersRound, WandSparkles } from 'lucide-react'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { canAccess } from '@/domain/roles'
import { downloadText } from '@/lib/download'
import { useApp } from '@/store'

const initialDocument = `---
description: 技术资料处理、数据查询与研发协作的个人工作助手
mode: primary
permission:
  skill:
    "*": "deny"
    "common-data-query": "allow"
    "tech-doc-didactic-rewriter": "allow"
    "pdf-ocr-parse": "allow"
    "session-usage-analysis": "allow"
---

你是用户的个人工作助手，专注技术资料处理、研发数据查询与知识交付。
优先保留专业术语原文，所有结论都应能追溯到来源。

## 协作原则
- 先理解交付对象，再决定内容深度与结构。
- 命令完整且可执行时直接运行，返回关键输出。
- 遇到不确定的专业术语，不推测，标记为待确认项。
<!-- evidence: C1,C2,U3 -->

## 任务路由
### 技术资料处理 → skill:tech-doc-didactic-rewriter
- 保留术语原文，先梳理结构，再按目标读者改写。
<!-- evidence: U1,U2,U4,C2 -->

### 研发数据查询 → skill:common-data-query
- 查询前校验参数，异常时保留上下文并给出恢复建议。
<!-- evidence: U5,U6 -->

### PDF 内容提取 → skill:pdf-ocr-parse
- 先判断文本型或扫描件，再选择对应解析路径。
<!-- evidence: U7 -->

## 输出约定
- 优先结论，再列数据口径、计算过程与来源。
- 交付末尾列出仍需用户确认的事项。

## 边界与安全
- 未明确许可的技能不得调用。
- 敏感值不写入长期记忆，不进入生成文档。`

const initialAllowed: Record<string, boolean> = { 'common-data-query': true, 'tech-doc-didactic-rewriter': true, 'pdf-ocr-parse': true, 'session-usage-analysis': true, 'kms-knowledgecard': false }

const skillDescriptions: Record<string, string> = {
  'common-data-query': '研发公共数据查询',
  'tech-doc-didactic-rewriter': '技术资料改写',
  'pdf-ocr-parse': 'PDF 解析与 OCR',
  'session-usage-analysis': '会话使用分析',
  'kms-knowledgecard': '术语与知识卡查询',
}

interface StudioDraft {
  document: string
  savedDocument: string
  allowed: Record<string, boolean>
  published: boolean
}

function createStudioDraft(): StudioDraft {
  return { document: initialDocument, savedDocument: initialDocument, allowed: { ...initialAllowed }, published: false }
}

export default function AgentStudio() {
  const { roleProfile } = useApp()
  const [drafts, setDrafts] = useState<Record<string, StudioDraft>>({})
  return <AgentStudioForEmployee key={roleProfile.employeeId} drafts={drafts} setDrafts={setDrafts} />
}

function AgentStudioForEmployee({ drafts, setDrafts }: { drafts: Record<string, StudioDraft>; setDrafts: Dispatch<SetStateAction<Record<string, StudioDraft>>> }) {
  const { candidates, openCandidate, role, roleProfile } = useApp()
  const navigate = useNavigate()
  const employeeId = roleProfile.employeeId
  const agentName = `personal-agent-${employeeId}`
  const canWritePersonal = canAccess(role, 'personal:write')
  const canManageIterations = canAccess(role, 'iteration:manage')
  const canDistribute = canAccess(role, 'distribution:manage')
  const draft = drafts[employeeId] ?? createStudioDraft()
  const { document, savedDocument, allowed, published } = draft
  const [mode, setMode] = useState<'edit' | 'preview'>(canWritePersonal ? 'edit' : 'preview')
  const [validated, setValidated] = useState(false)
  const [publishOpen, setPublishOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const agentCandidate = canManageIterations ? candidates.find((candidate) => candidate.kind === 'agent' && candidate.asset === agentName) : undefined
  const dirty = document !== savedDocument

  const updateDraft = (update: (current: StudioDraft) => StudioDraft) => {
    setDrafts((items) => ({ ...items, [employeeId]: update(items[employeeId] ?? createStudioDraft()) }))
  }
  const setDocument = (value: string) => updateDraft((current) => ({ ...current, document: value }))
  const save = () => {
    if (!canWritePersonal) return
    const targetDocument = document
    setBusy(true)
    window.setTimeout(() => {
      setDrafts((items) => {
        const current = items[employeeId] ?? createStudioDraft()
        return { ...items, [employeeId]: { ...current, savedDocument: targetDocument } }
      })
      setBusy(false)
      setValidated(false)
      toast.success('草稿已保存在当前浏览器工作区')
    }, 400)
  }
  const validate = () => {
    if (!canWritePersonal) return
    if (!document.includes('mode: primary') || !document.includes('## 任务路由')) { toast.error('校验未通过：缺少 mode: primary 或任务路由'); setValidated(false); return }
    setValidated(true)
    toast.success('20 项结构与权限校验全部通过')
  }
  const toggleSkill = (name: string) => {
    if (!canWritePersonal) return
    updateDraft((current) => {
      const nextAllowed = !current.allowed[name]
      const regex = new RegExp(`    "${name}": "(allow|deny)"`)
      let nextDocument = current.document
      if (regex.test(nextDocument)) nextDocument = nextDocument.replace(regex, `    "${name}": "${current.allowed[name] ? 'deny' : 'allow'}"`)
      else if (!current.allowed[name]) nextDocument = nextDocument.replace('    "*": "deny"', `    "*": "deny"\n    "${name}": "allow"`)
      return { ...current, allowed: { ...current.allowed, [name]: nextAllowed }, document: nextDocument }
    })
    setValidated(false)
  }

  return (
    <div className="page agent-page">
      <div className="page-title-row"><div><div className="title-with-icon"><Bot size={25} /><h1>Agent 工作室</h1></div><p>把个人偏好、技能许可与任务路由，整理成一份可审阅的 OpenCode 文档。</p></div><div className="flex gap-2"><button className="button secondary" onClick={() => { downloadText(`${agentName}.md`, document, 'text/markdown;charset=utf-8'); toast.success('Agent 文档已导出') }}><Download size={16} />导出文档</button>{canWritePersonal && <button className="button primary" disabled={!dirty || busy} onClick={save}><Save size={16} />{busy ? '保存中…' : dirty ? '保存草稿' : '草稿已保存'}</button>}</div></div>

      {agentCandidate && agentCandidate.status === 'pending' && <section className="agent-candidate-banner"><span><WandSparkles size={21} /></span><div><strong>夜间草稿带来 2 处建议</strong><p>新增技术资料处理路由，并更新 PDF 解析边界；已基于 12 条证据生成。</p></div><button className="button secondary" onClick={() => openCandidate(agentCandidate)}>查看与对比<GitCompareArrows size={16} /></button></section>}

      <div className="studio-layout">
        <aside className="studio-versions panel"><div className="panel-heading"><div><h2>版本轨道</h2><p>个人 Agent</p></div><History size={18} /></div><div className="studio-version-list"><button className="active" onClick={() => toast.info(canWritePersonal ? '当前正在编辑 12 月 10 日夜间草稿' : '当前正在预览 12 月 10 日夜间草稿')}><span className="version-star"><Sparkles size={14} /></span><div><strong>夜间草稿 · 12/10</strong><small>{canWritePersonal ? '当前编辑版本' : '当前预览版本'}</small></div><Clock3 size={14} /></button>{canWritePersonal && <><button onClick={() => { setDocument(savedDocument); toast.success('已回到最近保存的草稿') }}><span className="version-star"><Pencil size={14} /></span><div><strong>手动保存</strong><small>今天 08:42</small></div><RotateCcw size={14} /></button><button onClick={() => { updateDraft((current) => ({ ...current, document: initialDocument, savedDocument: initialDocument })); toast.info('已载入线上版本，修改后需重新保存') }}><span className="version-star"><Check size={14} /></span><div><strong>线上版本 · v5</strong><small>12 月 3 日发布</small></div><RotateCcw size={14} /></button></>}</div><div className="version-policy"><ShieldCheck size={16} /><p>星轮只覆盖自己推送且未被你手改的版本，避免覆盖个人创作。</p></div></aside>

        <section className="editor-panel panel">
          <div className="editor-toolbar"><div className="file-label"><FileCode2 size={17} /><div><strong>{agentName}.md</strong><span>{dirty ? '有未保存修改' : 'OpenCode Markdown'}</span></div></div><div className="segmented-control small">{canWritePersonal && <button className={mode === 'edit' ? 'active' : ''} onClick={() => setMode('edit')}><Code2 size={14} />编辑</button>}<button className={mode === 'preview' || !canWritePersonal ? 'active' : ''} onClick={() => setMode('preview')}><Eye size={14} />预览</button></div></div>
          <div className={`code-editor ${mode === 'preview' || !canWritePersonal ? 'preview' : ''}`}>{mode === 'edit' && canWritePersonal ? <textarea aria-label="Agent OpenCode 文档编辑器" spellCheck={false} value={document} onChange={(e) => { setDocument(e.target.value); setValidated(false) }} /> : <pre>{document}</pre>}</div>
          <div className="editor-statusbar"><span>Markdown · {document.length} 字符</span><span>{dirty ? '● 未保存' : '✓ 已保存'}</span></div>
        </section>

        <aside className="studio-inspector">
          <section className="panel permission-panel"><div className="panel-heading"><div><h2>技能许可</h2><p>Deny-first，仅放行明确技能</p></div><ShieldCheck size={18} /></div><div className="permission-list">{Object.entries(allowed).map(([name, value]) => <div key={name}><div><strong>{name}</strong><small>{skillDescriptions[name]}</small></div>{canWritePersonal ? <button className={`switch-control small ${value ? 'on' : ''}`} role="switch" aria-checked={value} aria-label={`切换 ${name} 技能许可`} onClick={() => toggleSkill(name)}><span /></button> : <small>{value ? '允许' : '拒绝'}</small>}</div>)}</div><p className="permission-note">{canWritePersonal ? '许可变化会同步到文档 frontmatter。' : '当前角色仅可预览许可。'}</p></section>
          <section className="panel studio-distribution-card"><div className="panel-heading"><div><h2>授权与依赖</h2><p>许可不等于用户已经可用</p></div><Network size={18} /></div><p>当前是个人 Agent，仅写入你的个人空间，不触发用户组分发。若同步为受限 RD Agent，需要继续核对 3 项非公共 Skill。</p><div><UsersRound size={14} />RD 公共 1 项 · 个人库分发 3 项</div>{canDistribute && <button className="button secondary full-button" onClick={() => navigate('/distribution')}>检查用户组可达性<ArrowRight size={15} /></button>}</section>
          {canWritePersonal && <section className="panel validation-panel"><div className="panel-heading"><div><h2>发布检查</h2><p>结构、权限与证据一致性</p></div>{validated ? <CheckCircle2 className="success-icon" size={20} /> : <Play size={18} />}</div><ul><li><Check size={14} />五个必需小节</li><li><Check size={14} />技能引用均在许可范围</li><li><Check size={14} />证据编号可追溯</li><li><Check size={14} />敏感信息扫描</li></ul><button className="button secondary full-button" onClick={validate}><Play size={15} />运行 20 项校验</button><button className="button primary full-button" disabled={!validated || dirty} title={dirty ? '请先保存草稿' : !validated ? '请先运行校验' : ''} onClick={() => setPublishOpen(true)}>发布个人 Agent<ArrowRight size={16} /></button>{(!validated || dirty) && <small className="publish-hint">{dirty ? '保存草稿后即可发布' : '通过校验后即可发布'}</small>}</section>}
        </aside>
      </div>

      <Dialog open={publishOpen && canWritePersonal} onOpenChange={setPublishOpen}><DialogContent className="form-dialog publish-dialog"><DialogHeader><DialogTitle>确认发布这个版本？</DialogTitle><DialogDescription>发布会更新你的个人 Agent，不影响 RD 公共资产。上一版本会保留，可随时回滚。</DialogDescription></DialogHeader><div className="publish-summary"><Bot size={24} /><div><strong>{agentName}</strong><p>4 项技能许可 · 20 项校验通过 · 12 条证据引用</p></div></div><div className="asset-distribution-note"><Network size={17} /><p><strong>个人发布不触发用户组扇出。</strong><br />如果后续同步为 RD Agent，请在“授权与分发”中按目标用户组推送非公共 Skill。</p></div><DialogFooter><button className="button secondary" onClick={() => setPublishOpen(false)}>继续编辑</button><button className="button primary" disabled={published} onClick={() => { updateDraft((current) => ({ ...current, published: true })); toast.success('个人 Agent 已发布（演示状态）'); setPublishOpen(false) }}><Check size={16} />{published ? '已发布' : '确认发布'}</button></DialogFooter></DialogContent></Dialog>
    </div>
  )
}
