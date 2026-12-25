type Props = {
  value: number
  invalid?: boolean
  onChange: (value: number) => void
}

/** Number input whose empty state is NaN, which the validation then reports. */
export function NumberField({ value, invalid, onChange }: Props) {
  return (
    <input
      className="control"
      type="number"
      step="any"
      value={Number.isFinite(value) ? value : ''}
      aria-invalid={invalid}
      onChange={(event) => onChange(event.target.value === '' ? NaN : Number(event.target.value))}
    />
  )
}
