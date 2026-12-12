import { useId } from 'react'

export function StarMark({ size = 38, className = '' }: { size?: number; className?: string }) {
  const id = useId().replace(/:/g, '')
  return (
    <svg width={size} height={size} viewBox="0 0 44 44" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="8" y1="5" x2="37" y2="39" gradientUnits="userSpaceOnUse">
          <stop stopColor="#5577F5" />
          <stop offset="1" stopColor="#9464E8" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="40" height="40" rx="14" fill={`url(#${id})`} />
      <ellipse cx="22" cy="22" rx="15" ry="7.5" transform="rotate(-35 22 22)" stroke="white" strokeOpacity=".65" strokeWidth="1.4" />
      <path d="M22 10.5L24.5 19.5L33.5 22L24.5 24.5L22 33.5L19.5 24.5L10.5 22L19.5 19.5L22 10.5Z" fill="white" />
      <circle cx="34.5" cy="11.5" r="2" fill="#DCE8FF" />
    </svg>
  )
}

export function TinyStar({ className = '' }: { className?: string }) {
  return <svg className={className} viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M10 1.5L11.9 8.1L18.5 10L11.9 11.9L10 18.5L8.1 11.9L1.5 10L8.1 8.1L10 1.5Z" fill="currentColor" /></svg>
}
