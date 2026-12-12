import { useMemo, useRef, useState } from 'react'
import { AlertTriangle, ArrowRight, Bot, Check, CheckCircle2, ChevronDown, ChevronRight, CircleAlert, Clock3, CloudUpload, Code2, FileArchive, FileSpreadsheet, Globe2, Info, Link2, LoaderCircle, LockKeyhole, Network, Plus, RefreshCw, Send, ShieldCheck, Upload, UserPlus, UsersRound } from 'lucide-react'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { agentProfiles } from '@/distribution-data'
import { useApp } from '@/store'

const modeLabels = { public: 'RD 公共', personal_dist: '个人库分发', shadow_public: '个人版优先' }
const scopeLabels = { all: '全部成员', missing: '仅缺装', outdated: '仅旧版' }

export default function Distribution() {
  const { distributionSkills, distributionTasks, allowedUsers, updateAllowedUsers, openFanout } = useApp()
  const [agentId, setAgentId] = useState(agentProfiles[0].id)
  const [groupOpen, setGroupOpen] = useState(false)
  const [groupTab, setGroupTab] = useState<'manual' | 'csv'>('manual')
  const [mergeMode, setMergeMode] = useState<'merge' | 'overwrite'>('merge')
  const [userText, setUserText] = useState('')
  const [ignoreInvalid, setIgnoreInvalid] = useState(false)
  const [confirmGroup, setConfirmGroup] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [expandedTask, setExpandedTask] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const agent = agentProfiles.find((item) => item.id === agentId) ?? agentProfiles[0]

  const parsedUsers = useMemo(() => {
    const lines = userText.split(/[\n,;，；\s]+/).map((item) => item.trim().toUpperCase()).filter(Boolean)
    const valid = [...new Set(lines.filter((item) => /^E\d+$/.test(item)))]
    const invalid = [...new Set(lines.filter((item) => !/^E\d+$/.test(item)))]
    return { valid, invalid }
  }, [userText])
  const effectiveUsers = mergeMode === 'merge' ? [...new Set([...allowedUsers, ...parsedUsers.valid])] : [...new Set(['E925085', ...parsedUsers.valid])]
  const referencedAgents = distributionSkills.filter((skill) => skill.mode !== 'public').length

  const openGroup = () => {
    setUserText(allowedUsers.join('\n'))
    setGroupTab('manual')
    setConfirmGroup(false)
    setIgnoreInvalid(false)
    setGroupOpen(true)
  }
  const saveGroup = () => {
    if (!parsedUsers.valid.length) { toast.error('请至少输入一个有效工号，例如 E925085'); return }
    if (parsedUsers.invalid.length && !ignoreInvalid) { toast.error('存在无效工号，请修正或明确选择忽略'); return }
    if (!confirmGroup) { setConfirmGroup(true); return }
    updateAllowedUsers(effectiveUsers)
    setGroupOpen(false)
    toast.success(`用户组已更新为 ${effectiveUsers.length} 人，平台侧待同步`)
  }
  const sync = () => {
    setSyncing(true)
    window.setTimeout(() => { setSyncing(false); toast.success('已重新采集用户组与个人库状态，状态截至 11:50') }, 650)
  }
  const installed = (skill: typeof distributionSkills[number]) => skill.members.filter((member) => !member.owner && member.state !== 'missing' && member.state !== 'uncollectable').length
  const actionable = (skill: typeof distributionSkills[number]) => skill.members.filter((member) => !member.owner && ['missing', 'outdated', 'modified'].includes(member.state)).length

  return (
    <div className="page distribution-page">
      <div className="page-title-row"><div><div className="title-with-icon"><Network size={25} /><h1>授权与分发</h1></div><p>以 Agent 为入口，确保每个被引用的 Skill 都能抵达正确的用户。</p></div><button className="button secondary" disabled={syncing} onClick={sync}>{syncing ? <LoaderCircle className="spin" size={16} /> : <RefreshCw size={16} />}{syncing ? '同步中…' : '同步最新状态'}</button></div>

      <section className="dist-agent-bar panel">
        <div className="dist-agent-select"><span className="dist-agent-icon"><Bot size={22} /></span><div><label htmlFor="dist-agent">当前治理 Agent</label><div className="select-wrap full"><select id="dist-agent" value={agentId} onChange={(event) => setAgentId(event.target.value)}>{agentProfiles.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select><ChevronDown size={15} /></div></div></div>
        <div className="dist-agent-meta"><span className={`status-pill ${agent.restricted ? 'violet' : 'success'}`}>{agent.restricted ? <UsersRound size={12} /> : <Globe2 size={12} />}{agent.restricted ? '指定用户组' : '全 RD 可见'}</span><p>{agent.description}</p></div>
        <div className="dist-agent-version"><span>当前版本</span><strong>{agent.version}</strong><small>{agent.sha}</small></div>
      </section>

      {!agent.restricted ? <section className="panel dist-global-empty"><span><Globe2 size={31} /></span><h2>全域 Agent 不需要个人库扇出</h2><p>general 使用 <code>"*": "allow"</code> 通配许可，可访问全部 RD 公共 Skill。具体 Skill 缺装推断与用户组分发仅适用于指定用户组的 Agent。</p><div><ShieldCheck size={16} />绑定真值来自 Agent 文档中的 permission.skill，而不是 agents.json。</div></section> : <>
        <div className="dist-top-grid">
          <section className="panel dist-access-panel">
            <div className="panel-heading"><div><h2>用户组授权</h2><p>{agent.group} · 仅这些用户可见此 Agent</p></div><button className="button secondary small-button" onClick={openGroup}><UserPlus size={15} />管理用户组</button></div>
            <div className="dist-access-body"><div className="dist-member-count"><strong>{allowedUsers.length}</strong><span>授权成员</span><small>Owner 固定包含</small></div><div className="dist-user-chips">{allowedUsers.slice(0, 6).map((id) => <span key={id}>{id}{id === 'E925085' && <LockKeyhole size={11} />}</span>)}{allowedUsers.length > 6 && <button onClick={openGroup}>+{allowedUsers.length - 6}<ArrowRight size={12} /></button>}</div></div>
            <div className="dist-access-note"><Info size={15} /><p>Agent 默认全域可见；一旦指定用户组，引用的非公共 Skill 必须单独分发，授权不会自动传递。</p></div>
          </section>

          <section className="panel dist-truth-panel"><div className="panel-heading"><div><h2>绑定真值</h2><p>直接读取 Agent 文档的 allow 列表</p></div><Link2 size={18} /></div><pre>{`permission:
  skill:
    "*": "deny"
    "common-data-query": "allow"
    "tech-doc-didactic-rewriter": "allow"
    "pdf-ocr-parse": "allow"
    "session-usage-analysis": "allow"`}</pre><div className="dist-truth-footer"><span><CheckCircle2 size={14} />4 项显式许可</span><span>{referencedAgents} 项需要分发</span></div></section>
        </div>

        <section className="panel dist-skills-panel">
          <div className="panel-heading"><div><h2>Skill 可达性</h2><p>公共可用性、个人库安装状态与版本覆盖统一核对</p></div><div className="dist-legend"><span><i className="public" />RD 公共</span><span><i className="personal" />个人库分发</span><span><i className="attention" />待处理</span></div></div>
          <div className="dist-skill-table"><div className="dist-skill-head"><span>引用 Skill</span><span>提供方式</span><span>成员覆盖</span><span>待处理</span><span>操作</span></div>{distributionSkills.map((skill) => {
            const covered = installed(skill)
            const total = skill.members.filter((member) => !member.owner && member.state !== 'uncollectable').length
            const pending = actionable(skill)
            return <div className="dist-skill-row" key={skill.id}><span className="dist-skill-name"><i><Code2 size={17} /></i><span><strong>{skill.name}</strong><small>{skill.version} · {skill.sha}</small></span></span><span><b className={`dist-mode ${skill.mode}`}>{modeLabels[skill.mode]}</b><small className="dist-mode-desc">{skill.mode === 'public' ? '全 RD 可用' : skill.mode === 'shadow_public' ? '公共版保持不变' : '不进入 RD 快照'}</small></span><span className="dist-coverage"><div><strong>{covered} / {total}</strong><small>状态截至 11:48</small></div><i><b style={{ width: `${total ? covered / total * 100 : 0}%` }} /></i></span><span>{pending && skill.mode !== 'public' ? <b className="dist-pending"><CircleAlert size={13} />{pending} 人待更新</b> : <b className="dist-ready"><Check size={13} />全部可用</b>}</span><span>{skill.mode === 'public' ? <button className="button ghost small-button" onClick={() => toast.info('此 Skill 已进入 RD 全量快照，无需向个人库分发')}>查看说明<Info size={14} /></button> : <button className="button secondary small-button" onClick={() => openFanout(skill)}><Send size={14} />向用户组分发</button>}</span></div>
          })}</div>
          <div className="dist-skill-footnote"><ShieldCheck size={15} /><p>个人库分发是正常治理路径，不会被当作公共域悬空引用。同名时用户会看到“你使用的是个人库这份”。</p></div>
        </section>

        <section className="panel dist-tasks-panel"><div className="panel-heading"><div><h2>最近分发任务</h2><p>成功、跳过与运行时状态均可追溯</p></div><span className="status-pill success">仅成功写入台账</span></div><div className="dist-task-list">{distributionTasks.slice(0, 4).map((task) => <div className="dist-task" key={task.id}><button onClick={() => setExpandedTask(expandedTask === task.id ? null : task.id)} aria-expanded={expandedTask === task.id}><span className={`dist-task-status ${task.status}`}>{task.status === 'completed' ? <CheckCircle2 size={17} /> : task.status === 'running' ? <LoaderCircle className="spin" size={17} /> : <AlertTriangle size={17} />}</span><div><strong>{task.skill}</strong><small>{task.id} · {task.agent}</small></div><span>{scopeLabels[task.scope]}</span><span><b>{task.success}</b> 成功</span><span><b>{task.skipped}</b> 跳过</span><time>{task.time}</time><ChevronRight className={expandedTask === task.id ? 'rotated' : ''} size={15} /></button>{expandedTask === task.id && <div className="dist-task-detail"><div><FileArchive size={15} /><p><strong>归档完成</strong><span>所有被覆盖成员均已生成回滚依据</span></p></div><div><CloudUpload size={15} /><p><strong>文件写入完成</strong><span>{task.success} 位成员成功，{task.skipped} 位安全跳过</span></p></div><div><Clock3 size={15} /><p><strong>等待运行时生效</strong><span>平台实例重启后使用新版本，星轮不代为重启</span></p></div></div>}</div>)}</div></section>
      </>}

      <Dialog open={groupOpen} onOpenChange={setGroupOpen}><DialogContent className="form-dialog group-dialog"><DialogHeader><DialogTitle>管理 Agent 用户组</DialogTitle><DialogDescription>{agent.name} · 使用工号授权。Owner 仅可提交工号列表，不能改为全域或组织域。</DialogDescription></DialogHeader>
        {!confirmGroup ? <div className="group-form"><div className="segmented-control"><button className={mergeMode === 'merge' ? 'active' : ''} onClick={() => setMergeMode('merge')}><Plus size={14} />增量添加</button><button className={mergeMode === 'overwrite' ? 'active' : ''} onClick={() => setMergeMode('overwrite')}><UsersRound size={14} />覆盖名单</button></div><p className="group-mode-help">{mergeMode === 'merge' ? '保留现有成员，只添加新工号。' : '以本次名单为准；Owner 会自动保留，移除成员不会删除其个人 Skill。'}</p><div className="page-tabs group-tabs"><button className={groupTab === 'manual' ? 'active' : ''} onClick={() => setGroupTab('manual')}>手工输入</button><button className={groupTab === 'csv' ? 'active' : ''} onClick={() => setGroupTab('csv')}>上传 CSV</button></div>{groupTab === 'manual' ? <div><label className="field-label" htmlFor="group-users">成员工号，每行一个</label><textarea id="group-users" className="field-textarea group-textarea" value={userText} onChange={(event) => setUserText(event.target.value)} placeholder={'E920031\nE920046\nE920055'} /></div> : <div className="group-upload" onClick={() => fileRef.current?.click()}><FileSpreadsheet size={26} /><strong>选择 CSV 文件读取工号</strong><p>支持 employee_id 列或单列工号，仅在浏览器本地解析</p><button className="button secondary small-button"><Upload size={14} />选择文件</button><input ref={fileRef} className="sr-only" type="file" accept=".csv,.txt" onChange={(event) => { const file = event.target.files?.[0]; if (!file) return; const reader = new FileReader(); reader.onload = () => { const raw = String(reader.result ?? ''); setUserText(raw.replace(/employee_id|工号|emp|name|姓名/gi, '')); toast.success(`已读取 ${file.name}`) }; reader.readAsText(file) }} /></div>}
          <div className={`group-parse-result ${parsedUsers.invalid.length ? 'has-error' : ''}`}><span>识别 <strong>{parsedUsers.valid.length}</strong> 个有效工号</span>{parsedUsers.invalid.length > 0 && <span><AlertTriangle size={13} />{parsedUsers.invalid.length} 个无效值：{parsedUsers.invalid.slice(0, 3).join('、')}</span>}</div>{parsedUsers.invalid.length > 0 && <label className="group-ignore"><input type="checkbox" checked={ignoreInvalid} onChange={(event) => setIgnoreInvalid(event.target.checked)} />忽略无效行，仅提交有效工号</label>}
        </div> : <div className="group-confirm"><span><UsersRound size={26} /></span><h3>确认将用户组调整为 {effectiveUsers.length} 人？</h3><p>{mergeMode === 'merge' ? `新增 ${effectiveUsers.length - allowedUsers.length} 人，保留原有 ${allowedUsers.length} 人。` : '以本次名单覆盖平台现状，历史差异会记录到审计流水。'}</p><div><Info size={15} />变更先进入待同步状态，不会自动为新增成员分发 Skill；请继续到“Skill 可达性”处理。</div></div>}
        <DialogFooter><button className="button secondary" onClick={() => confirmGroup ? setConfirmGroup(false) : setGroupOpen(false)}>{confirmGroup ? '返回修改' : '取消'}</button><button className="button primary" onClick={saveGroup}>{confirmGroup ? '确认提交用户组' : '预览授权变化'}<ArrowRight size={15} /></button></DialogFooter>
      </DialogContent></Dialog>
    </div>
  )
}
