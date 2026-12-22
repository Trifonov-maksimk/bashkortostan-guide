export function Amount({ value, onChange, max = 1000000000 }: { value: number; onChange: (n: number) => void; max?: number }) {
  return <input type="number" min="0" max={max} step="0.01" value={value || ''} placeholder="0"
    onChange={e => onChange(Math.max(0, Math.min(max, Number(e.target.value))))} />
}
