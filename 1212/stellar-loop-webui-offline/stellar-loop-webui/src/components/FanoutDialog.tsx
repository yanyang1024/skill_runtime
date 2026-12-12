import { useMemo, useState } from 'react'
import { AlertTriangle, ArrowLeft, ArrowRight, Check, CheckCircle2, ChevronRight, CircleAlert, Clock3, CloudDownload, Code2, FileArchive, Info, LoaderCircle, LockKeyhole, Send, ShieldCheck, UserRoundCheck, UsersRound, X } from 'lucide-react'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useApp } from '@/store'
import type { FanoutMember, FanoutScope, FanoutSkill } from '@/types'

const stateLabels = {
  current: '已是最新', missing: '待安装', outdated: '版本过旧', modified: '个人修改版', uncollectable: '状态不可采集',
}

function targetsFor(members: FanoutMember[], scope: FanoutScope) {
  return members.filter((member) => {
    if (member.owner || member.state === 'uncollectable') return false
    if (scope === 'all') return true
    if (scope === 'missing') return member.state === 'missing'
    return member.state === 'outdated' || member.state === 'modified'
  })
}

export default function FanoutDialog() {
  const { activeFanout } = useApp()
  if (!activeFanout) return null
  return <FanoutDialogInner key={`${activeFanout.id}-${activeFanout.sha}`} skill={activeFanout} />
}

function FanoutDialogInner({ skill }: { skill: FanoutSkill }) {
  const { closeFanout, completeFanout } = useApp()
  const [step, setStep] = useState<'scope' | 'preview' | 'confirm' | 'result'>('scope')
  const [scope, setScope] = useState<FanoutScope>('missing')
  const [busy, setBusy] = useState(false)
  const [resultTask, setResultTask] = useState('')
  const [resultCount, setResultCount] = useState(0)
  const targets = useMemo(() => targetsFor(skill.members, scope), [skill.members, scope])
  const missingCount = targetsFor(skill.members, 'missing').length
  const outdatedCount = targetsFor(skill.members, 'outdated').length
  const allCount = targetsFor(skill.members, 'all').length
  const steps = ['选择范围', '成员预览', '确认分发']

  const commit = () => {
    setBusy(true)
    const targetCount = targets.length
    window.setTimeout(() => {
      const taskId = completeFanout(skill.id, scope)
      if (!taskId) { setBusy(false); toast.error('资产已失效或当前角色无权创建分发任务'); closeFanout(); return }
      setResultTask(taskId)
      setResultCount(targetCount)
      setBusy(false)
      setStep('result')
    }, 900)
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && closeFanout()}>
      <DialogContent className="fanout-dialog" showCloseButton={false}>
        <DialogHeader className="fanout-header">
          <div className="fanout-title-icon"><Send size={21} /></div>
          <div><div className="fanout-eyebrow">SKILL 用户组分发</div><DialogTitle>{skill.name}</DialogTitle><DialogDescription>{skill.version} · {skill.sha} · {skill.size}</DialogDescription></div>
          <button className="icon-button" disabled={busy} onClick={closeFanout} aria-label="关闭分发窗口"><X size={19} /></button>
        </DialogHeader>

        {step !== 'result' && <div className="fanout-steps" aria-label="分发步骤">{steps.map((label, index) => <div key={label} className={(step === 'scope' && index === 0) || (step === 'preview' && index === 1) || (step === 'confirm' && index === 2) ? 'active' : (steps.indexOf(label) < ['scope', 'preview', 'confirm'].indexOf(step) ? 'done' : '')}><span>{index + 1}</span><strong>{label}</strong>{index < 2 && <ChevronRight size={14} />}</div>)}</div>}

        <div className="fanout-body">
          {step === 'scope' && <>
            <div className={`fanout-mode-note ${skill.mode}`}>
              {skill.mode === 'shadow_public' ? <AlertTriangle size={19} /> : <Info size={19} />}
              <div><strong>{skill.mode === 'shadow_public' ? '成员将使用个人库这份' : '分发到成员个人 Skill 空间'}</strong><p>{skill.mode === 'shadow_public' ? 'RD 公共版保持不变；分发后，同名个人版将优先于公共版生效。' : '此 Skill 不在 RD 公共快照中，只有获得分发的用户可以使用。'}</p></div>
            </div>
            <div className="fanout-agent-reference"><LockKeyhole size={16} /><span>引用 Agent</span><strong>rd-research-copilot</strong><small>指定用户组 · {skill.members.length} 人</small></div>
            <label className="field-label">选择本次分发范围</label>
            <div className="fanout-scope-grid">
              <button className={scope === 'missing' ? 'active' : ''} onClick={() => setScope('missing')}><span><CloudDownload size={18} />仅缺装</span><strong>{missingCount}</strong><small>只安装个人库中尚未拥有的成员</small></button>
              <button className={scope === 'outdated' ? 'active' : ''} onClick={() => setScope('outdated')}><span><Clock3 size={18} />仅旧版</span><strong>{outdatedCount}</strong><small>更新旧版与个人修改版，覆盖前归档</small></button>
              <button className={scope === 'all' ? 'active' : ''} onClick={() => setScope('all')}><span><UsersRound size={18} />全部成员</span><strong>{allCount}</strong><small>按当前用户组完整校准一次版本</small></button>
            </div>
            <div className="fanout-guardrails"><span><FileArchive size={15} />覆盖前逐成员归档</span><span><ShieldCheck size={15} />Owner 固定版本不覆盖</span><span><Code2 size={15} />包大小 {skill.size} / 10 MB</span></div>
          </>}

          {step === 'preview' && <>
            <div className="fanout-preview-summary"><div><span>本次目标</span><strong>{targets.length} 人</strong></div><div><span>范围</span><strong>{scope === 'all' ? '全部成员' : scope === 'missing' ? '仅缺装' : '仅旧版'}</strong></div><div><span>状态截至</span><strong>11:48</strong></div></div>
            <div className="fanout-member-table"><div className="fanout-member-head"><span>成员</span><span>当前状态</span><span>分发后版本</span></div>{targets.map((member) => <div className="fanout-member-row" key={member.id}><span><i>{member.name.slice(0, 1)}</i><b>{member.name}<small>{member.id}</small></b></span><span className={`member-state ${member.state}`}>{member.state === 'modified' && <CircleAlert size={13} />}{stateLabels[member.state]}<small>{member.version}</small></span><strong>{skill.version}</strong></div>)}</div>
            {targets.length === 0 && <div className="fanout-zero"><CheckCircle2 size={25} /><strong>当前范围内没有需要分发的成员</strong><p>可以返回选择其他范围，或关闭窗口。</p></div>}
            <div className="fanout-exclusions"><LockKeyhole size={15} /><p><strong>自动排除 2 人：</strong>Owner 林默保持固定版本；韩一（E922014）状态不可采集，不执行写入。</p></div>
          </>}

          {step === 'confirm' && <>
            <div className="fanout-confirm-hero"><span><FileArchive size={26} /></span><h3>先归档，再写入 {targets.length} 位成员</h3><p>这是一次批量个人库覆盖操作。平台不会自动重启，运行中实例将在重启后使用新版本。</p></div>
            <div className="fanout-check-list"><div><Check size={16} /><p><strong>逐成员下载并归档现有版本</strong><small>归档失败的成员会自动跳过，绝不裸覆盖。</small></p></div><div><Check size={16} /><p><strong>提交后重新校验 Agent 用户组与分发模式</strong><small>若授权或公共版状态发生变化，本次预览会失效。</small></p></div><div><Check size={16} /><p><strong>只记录成功结果，保留完整审计轨迹</strong><small>可在分发任务中查看每位成员的回执。</small></p></div></div>
            {skill.mode === 'shadow_public' && <div className="fanout-final-warning"><AlertTriangle size={17} />你确认让目标成员使用个人库中的 {skill.version}，而不是 RD 公共版本。</div>}
          </>}

          {step === 'result' && <div className="fanout-result"><div className="fanout-result-orbit"><CheckCircle2 size={35} /></div><h3>分发任务已完成</h3><p>任务 {resultTask} · 结果已写入分发台账</p><div className="fanout-result-stats"><div><strong>{resultCount}</strong><span>成功写入</span></div><div><strong>1</strong><span>安全跳过</span></div><div><strong>0</strong><span>写入失败</span></div></div><div className="fanout-runtime-note"><Clock3 size={17} /><div><strong>文件已更新，运行时等待重启</strong><p>星轮不会代替平台重启实例。新会话或实例重启后使用新版本。</p></div></div><button className="text-button" onClick={closeFanout}>返回授权与分发中心<ArrowRight size={14} /></button></div>}
        </div>

        {step !== 'result' && <div className="fanout-footer"><button className="button secondary" disabled={busy} onClick={() => step === 'scope' ? closeFanout() : setStep(step === 'preview' ? 'scope' : 'preview')}>{step !== 'scope' && <ArrowLeft size={15} />}{step === 'scope' ? '取消' : '上一步'}</button><div><span>{step === 'preview' ? `${targets.length} 位目标成员` : ''}</span>{step === 'scope' && <button className="button primary" disabled={!allCount} onClick={() => setStep('preview')}>预览成员<ArrowRight size={16} /></button>}{step === 'preview' && <button className="button primary" disabled={!targets.length} onClick={() => setStep('confirm')}>确认范围<ArrowRight size={16} /></button>}{step === 'confirm' && <button className="button primary" disabled={busy} onClick={commit}>{busy ? <LoaderCircle className="spin" size={16} /> : <UserRoundCheck size={16} />}{busy ? '正在归档并分发…' : `确认向 ${targets.length} 人分发`}</button>}</div></div>}
      </DialogContent>
    </Dialog>
  )
}
