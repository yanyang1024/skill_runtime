import { BarChart3 } from 'lucide-react'
import { useApp } from '@/store'

export default function Usage() {
  const { assets, roleProfile } = useApp()

  return (
    <div className="page">
      <div className="page-title-row">
        <div>
          <div className="title-with-icon"><BarChart3 size={24} /><h1>使用情况</h1></div>
          <p>{roleProfile.name} 的当前角色用量视图 · Mock 只读数据</p>
        </div>
      </div>
      <section className="panel usage-list">
        {assets.map((asset) => (
          <div className="usage-row" key={asset.id}>
            <strong>{asset.name}</strong>
            <span>{asset.uses} 次调用</span>
            <span>{asset.errors} 个未修复错误</span>
          </div>
        ))}
      </section>
    </div>
  )
}
