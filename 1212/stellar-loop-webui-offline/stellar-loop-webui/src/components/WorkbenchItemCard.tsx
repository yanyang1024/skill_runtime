import { ArrowRight, Check, Clock3 } from 'lucide-react'
import { useNavigate } from 'react-router'
import { acknowledgementFor, resolutionFor, type WorkbenchItem } from '@/domain/workbench'
import { useApp } from '@/store'

export default function WorkbenchItemCard({ item, onAcknowledge }: { item: WorkbenchItem; onAcknowledge: (id: string) => void }) {
  const navigate = useNavigate()
  const { roleProfile } = useApp()
  const receipt = item.kind === 'action' ? resolutionFor(item, roleProfile.employeeId) : acknowledgementFor(item, roleProfile.employeeId)

  return (
    <article className={`workbench-item ${item.priority ?? 'normal'}`}>
      <div className="workbench-item-copy">
        <span>{item.kind === 'action' ? (receipt ? '已处理' : '待我处理') : (receipt ? '已确认' : '变化与告知')} · {item.createdAt}</span>
        <h3>{item.title}</h3>
        <p>{item.description}</p>
      </div>
      <div className="workbench-item-actions">
        <button className="button secondary small-button" onClick={() => navigate(item.route)}>查看对象<ArrowRight size={14} /></button>
        {item.kind === 'notice' && !receipt && <button className="button ghost small-button" onClick={() => onAcknowledge(item.id)}><Check size={14} />确认知晓</button>}
        {receipt && <small className="workbench-ack"><Clock3 size={12} />{receipt.employeeId} {item.kind === 'action' ? '已处理' : '已确认'}</small>}
      </div>
    </article>
  )
}
