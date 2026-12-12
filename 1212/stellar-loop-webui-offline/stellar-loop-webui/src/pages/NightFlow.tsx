import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { AlertTriangle, ArrowRight, Check, CheckCircle2, ChevronDown, ChevronRight, Download, FileText, LockKeyhole, MoonStar, ShieldCheck, Sparkles } from 'lucide-react'
import { toast } from 'sonner'
import { nightTasks } from '@/data'
import { canAccess } from '@/domain/roles'
import { downloadText } from '@/lib/download'
import { useApp } from '@/store'

export default function NightFlow() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [expanded, setExpanded] = useState<string | null>(searchParams.get('task'))
  const [showInfo, setShowInfo] = useState(false)
  const { candidates, role } = useApp()
  const navigate = useNavigate()
  const canManageIterations = canAccess(role, 'iteration:manage')

  useEffect(() => { setExpanded(searchParams.get('task')) }, [searchParams])
  const exportReport = () => {
    const report = `# 星轮夜间运行报告 · 2026-12-10\n\n${nightTasks.map((task) => `## ${task.time} ${task.name}\n- 状态：${task.status === 'done' ? '完成' : '需关注'}\n- 耗时：${task.duration}\n- ${task.detail}\n`).join('\n')}`
    downloadText('星轮-夜间报告-20261210.md', report, 'text/markdown;charset=utf-8')
    toast.success('夜间报告已导出')
  }

  return (
    <div className="page night-page">
      <div className="page-title-row"><div><div className="title-with-icon"><MoonStar size={24} /><h1>夜间观测</h1></div><p>看见每一次候选从何而来，也看见哪些失败没有被算到资产头上。</p></div><button className="button secondary" onClick={exportReport}><Download size={16} />导出运行报告</button></div>

      <section className="night-status-hero"><div className="night-sky" aria-hidden="true"><i /><i /><i /><span /></div><div className="night-status-copy"><span className="status-pill success"><CheckCircle2 size={13} />主链已完成</span><h2>昨夜，星轮运行了 4 小时 30 分。</h2><p>2026 年 12 月 10 日 02:00 — 06:30 · 下次运行明天 02:00</p><div className="night-kpis"><div><strong>1,854</strong><span>会话采集用户</span></div><div><strong>42</strong><span>偏好候选</span></div><div><strong>4</strong><span>Skill 修订任务</span></div><div><strong>49</strong><span>Agent 草稿</span></div></div></div><div className="completion-orbit"><span><strong>8 / 9</strong><small>环节正常</small></span></div></section>

      <div className="night-alert"><AlertTriangle size={18} /><div><strong>04:10 · yield-skill 修订候选复验未通过</strong><p>本地体检仍有 1 个 error，未进入 owner 裁决队列，也未写入平台。</p></div><button className="text-button" onClick={() => { setExpanded('revise'); setSearchParams({ task: 'revise' }); document.getElementById('task-revise')?.scrollIntoView({ behavior: 'smooth', block: 'center' }) }}>查看环节<ArrowRight size={15} /></button></div>

      <div className="night-layout">
        <section className="panel pipeline-panel"><div className="panel-heading"><div><h2>夜间主链</h2><p>点击环节查看输入、输出与运行摘要</p></div><span className="live-indicator"><span />只读观测</span></div><div className="pipeline-list">{nightTasks.map((task, index) => <div id={`task-${task.key}`} className={`pipeline-task ${expanded === task.key ? 'expanded' : ''}`} key={task.key}><button className="pipeline-task-main" onClick={() => setExpanded(expanded === task.key ? null : task.key)} aria-expanded={expanded === task.key}><time>{task.time}</time><span className={`pipeline-node ${task.status}`}>{task.status === 'done' ? <Check size={14} /> : <AlertTriangle size={14} />}</span><div><strong>{task.name}</strong><small>{task.output}</small></div><span className="task-duration">{task.duration}</span><ChevronDown size={16} /></button>{expanded === task.key && <div className="pipeline-detail"><p>{task.detail}</p><dl><div><dt>输入依赖</dt><dd>{index === 0 ? 'RD 平台与个人资产库' : nightTasks[index - 1].output}</dd></div><div><dt>写入策略</dt><dd>{index < 2 ? '只更新治理快照与信号' : '只产候选 · 不直接覆盖资产'}</dd></div><div><dt>运行标识</dt><dd>20261210_{task.time.replace(':', '')} · {task.key}</dd></div></dl><button className="text-button" onClick={() => toast.info('演示环境仅提供运行摘要，未连接原始日志')}><FileText size={14} />查看原始日志</button></div>}</div>)}</div></section>

        <aside className="night-aside">
          <section className="panel dependency-panel"><div className="panel-heading"><div><h2>数据依赖</h2><p>主链锁与快照状态</p></div><LockKeyhole size={18} /></div><div className="dependency-list"><div><span className="status-dot" /><p><strong>02:00 资产快照</strong><small>输入版本已固定，无版本漂移</small></p></div><div><span className="status-dot" /><p><strong>03:30 使用信号</strong><small>finished_at 口径，数据完整</small></p></div><div><span className="status-dot" /><p><strong>采集锁已释放</strong><small>03:30—04:20 串行执行</small></p></div><div><span className="status-dot" /><p><strong>推送保护开启</strong><small>手改版本不会被自动覆盖</small></p></div></div></section>
          <section className="panel attribution-panel"><div className="panel-heading"><div><h2>信号归因口径</h2><p>不是所有错误都属于资产</p></div><ShieldCheck size={18} /></div><button className="attribution-toggle" onClick={() => setShowInfo(!showInfo)} aria-expanded={showInfo}><span>查看错误分型说明</span><ChevronRight className={showInfo ? 'rotated' : ''} size={16} /></button>{showInfo && <div className="attribution-info"><p><b>未修复错误</b>才进入 Skill 归因；重试成功与用户中止单独展示。</p><p>依赖缺失、网络超时等环境问题不计入资产错误率。</p></div>}<div className="attribution-stats"><div><span>未修复</span><strong>5</strong></div><div><span>重试恢复</span><strong>12</strong></div><div><span>环境 / 输入</span><strong>18</strong></div></div></section>
          {canManageIterations && <section className="panel candidates-produced"><Sparkles size={20} /><div><strong>你的队列新增 {candidates.filter((c) => c.status === 'pending').length} 条</strong><p>所有候选都已通过版本与隐私检查。</p></div><button className="text-button" onClick={() => navigate('/iterations')}>去处理<ArrowRight size={14} /></button></section>}
        </aside>
      </div>
    </div>
  )
}
