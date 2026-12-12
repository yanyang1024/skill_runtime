import type { ReactNode } from 'react'
import { LockKeyhole } from 'lucide-react'
import { canAccess, type Capability } from '@/domain/roles'
import { useApp } from '@/store'

export default function RoleGate({ capability, children }: { capability: Capability; children: ReactNode }) {
  const { role } = useApp()

  if (canAccess(role, capability, { isOwner: true })) return children

  return (
    <section className="panel access-denied">
      <LockKeyhole size={28} />
      <h1>当前角色无权访问</h1>
      <p>此工作区需要更高的资产治理权限。Demo 可从右上角身份菜单切换角色。</p>
    </section>
  )
}
