'use client'

// Campos pequenos reaproveitados no formulário do catálogo e no inspetor do editor.
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { cn } from '@/lib/utils'

type Option<T extends string> = readonly T[] | Record<T, string>

export const Pick = <T extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label?: string
  value: T
  options: Option<T>
  onChange: (v: T) => void
  className?: string
}) => {
  const entries = Array.isArray(options)
    ? (options as readonly T[]).map((o) => [o, o] as const)
    : (Object.entries(options) as [T, string][])
  const control = (
    <Select value={value} onValueChange={(v) => onChange(v as T)}>
      <SelectTrigger className={cn('w-full', !label && className)} aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {entries.map(([v, l]) => (
          <SelectItem key={v} value={v}>
            {l}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
  if (!label) return control
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <Label className="text-xs">{label}</Label>
      {control}
    </div>
  )
}

export const NumField = ({
  label,
  value,
  onChange,
  step = 'any',
  min,
  className,
}: {
  label: string
  value: number
  onChange: (v: number) => void
  step?: number | 'any'
  min?: number
  className?: string
}) => (
  <div className={cn('flex flex-col gap-1', className)}>
    <Label className="text-xs">{label}</Label>
    <Input
      type="number"
      step={step}
      min={min}
      value={Number.isFinite(value) ? value : ''}
      onChange={(e) => onChange(e.target.valueAsNumber)}
    />
  </div>
)

export const TextField = ({
  label,
  value,
  onChange,
  className,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  className?: string
}) => (
  <div className={cn('flex flex-col gap-1', className)}>
    <Label className="text-xs">{label}</Label>
    <Input value={value} onChange={(e) => onChange(e.target.value)} />
  </div>
)

export const fmtSpeed = (mbps: number) =>
  mbps >= 1000 ? `${+(mbps / 1000).toFixed(1)}G` : `${mbps}M`
