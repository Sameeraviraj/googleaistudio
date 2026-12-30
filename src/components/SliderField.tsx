interface SliderFieldProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format?: (value: number) => string;
  disabled?: boolean;
  onChange: (value: number) => void;
}

export function SliderField({
  label,
  value,
  min,
  max,
  step,
  format,
  disabled = false,
  onChange,
}: SliderFieldProps) {
  const display = format ? format(value) : value.toFixed(2);
  return (
    <label className="flex flex-col gap-1.5 min-w-0 py-0.5">
      <div className="flex items-center justify-between gap-2 text-[11px] leading-tight min-w-0">
        <span className="text-slate-300 truncate">{label}</span>
        <span className="font-mono tabular-nums text-[10.5px] text-slate-100 shrink-0 whitespace-nowrap">
          {display}
        </span>
      </div>
      <div className="flex items-center h-3.5 px-0.5">
        <input
          type="range"
          className="studio-slider"
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(parseFloat(e.target.value))}
        />
      </div>
    </label>
  );
}
