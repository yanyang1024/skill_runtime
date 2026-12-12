import { ROLE_PROFILES, type UserRole } from '@/domain/roles'
import { useApp } from '@/store'

export default function RoleSwitcher() {
  const { role, setRole } = useApp()

  return (
    <label className="role-switcher">
      <span>演示身份</span>
      <select aria-label="切换演示身份" value={role} onChange={(event) => setRole(event.target.value as UserRole)}>
        {ROLE_PROFILES.map((profile) => (
          <option key={profile.id} value={profile.id}>{profile.name} · {profile.description} · {profile.employeeId}</option>
        ))}
      </select>
    </label>
  )
}
