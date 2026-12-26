import { zoneColor } from './fuzzyModel'

export function DegreeBar({ name, degree, colorIndex }: { name: string; degree: number; colorIndex: number }) {
  return (
    <div className="degree">
      <span className="degree-name" style={{ color: zoneColor(colorIndex) }}>{name}</span>
      <span className="degree-track"><span style={{ width: `${degree * 100}%`, background: zoneColor(colorIndex) }} /></span>
      <span className="degree-value">{degree.toFixed(2)}</span>
    </div>
  )
}
