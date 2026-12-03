'use client'

import {
  type BuildingDoc,
  type Device,
  DEVICE_TYPE_LABEL,
  type DeviceModel,
  expandPorts,
  type Floor,
  type Wall,
  WALL_MATERIALS,
  type WallMaterial,
} from '@netmap/api/netmap'
import { AlertTriangle, CircleX, Info, Trash2, Zap } from 'lucide-react'
import { useRef } from 'react'
import { toast } from 'sonner'

import { fmtSpeed, NumField, Pick, TextField } from '@/components/netmap/fields'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api, readFile, toastError } from '@/lib/api'
import { type Alert, type Analysis, portKey } from '@/lib/netmap/analysis'
import { direction, dist } from '@/lib/netmap/geometry'
import { cn } from '@/lib/utils'

import type { Sel } from './canvas'

type Props = {
  doc: BuildingDoc
  floor: Floor
  models: Map<string, DeviceModel>
  analysis: Analysis
  sel: Sel
  setSel: (s: Sel) => void
  hoverCable: string | null
  setHoverCable: (id: string | null) => void
  update: (fn: (d: BuildingDoc) => void) => void
  onAlert: (a: Alert) => void
  onDeleteSel: () => void
}

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="flex flex-col gap-2 border-b p-3">
    <h3 className="text-sm font-semibold">{title}</h3>
    {children}
  </section>
)

const SEV_ICON = {
  error: <CircleX className="size-4 shrink-0 text-red-500" />,
  warning: <AlertTriangle className="size-4 shrink-0 text-amber-500" />,
  info: <Info className="size-4 shrink-0 text-slate-500" />,
}

const FloorSettings = ({ floor, doc, update }: Pick3<Props, 'floor' | 'doc' | 'update'>) => {
  const fileRef = useRef<HTMLInputElement>(null)
  const setFloor = (fn: (f: Floor) => void) => update((d) => fn(d.floors.find((f) => f.id === floor.id)!))

  const upload = async (file?: File) => {
    if (!file) return
    try {
      const dataUrl = await readFile(file, 'dataUrl')
      const img = new Image()
      img.src = dataUrl
      await img.decode()
      const { src } = await api.post('images', { json: { dataUrl } }).json<{ src: string }>()
      // 1 px = 2 cm até calibrar
      setFloor((f) => (f.background = { src, metersPerPixel: 0.02, width: img.naturalWidth, height: img.naturalHeight, opacity: 0.5 }))
      toast.success('Planta carregada. Use "Calibrar" e marque uma distância conhecida.')
    } catch (e) {
      toastError(e)
    } finally {
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  return (
    <Section title="Andar">
      <TextField label="Nome" value={floor.name} onChange={(v) => setFloor((f) => (f.name = v))} />
      <NumField label="Pé-direito (m)" value={floor.height} onChange={(v) => setFloor((f) => (f.height = v))} />
      <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => upload(e.target.files?.[0])} />
      <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
        {floor.background ? 'Trocar planta de fundo' : 'Subir planta de fundo'}
      </Button>
      {floor.background && (
        <>
          <div className="flex flex-col gap-1">
            <Label className="text-xs">Opacidade da planta</Label>
            <input
              type="range"
              min={0.05}
              max={1}
              step={0.05}
              value={floor.background.opacity}
              onChange={(e) => setFloor((f) => (f.background!.opacity = e.target.valueAsNumber))}
            />
          </div>
          <p className="text-muted-foreground text-xs">
            Escala: 1 px = {(floor.background.metersPerPixel * 100).toFixed(2)} cm
          </p>
          <Button variant="ghost" size="sm" onClick={() => setFloor((f) => (f.background = null))}>
            Remover planta
          </Button>
        </>
      )}
      <Button
        variant="ghost"
        size="sm"
        className="text-red-600"
        disabled={doc.floors.length === 1}
        onClick={() => {
          if (!confirm(`Excluir o andar "${floor.name}" com suas paredes e dispositivos?`)) return
          update((d) => {
            const gone = new Set(d.devices.filter((x) => x.floorId === floor.id).map((x) => x.id))
            d.floors = d.floors.filter((f) => f.id !== floor.id)
            d.devices = d.devices.filter((x) => !gone.has(x.id))
            d.cables = d.cables.filter((c) => !gone.has(c.a.deviceId) && !gone.has(c.b.deviceId))
          })
        }}
      >
        <Trash2 /> Excluir andar
      </Button>
    </Section>
  )
}

type Pick3<T, K extends keyof T> = { [P in K]: T[P] }

const PortPanel = ({ deviceId, ...p }: Props & { deviceId: string }) => {
  const d = p.doc.devices.find((x) => x.id === deviceId)!
  const m = p.models.get(d.modelId)
  if (!m) return null
  const ports = expandPorts(m.ports)
  const devices = new Map(p.doc.devices.map((x) => [x.id, x]))
  const cables = new Map(p.doc.cables.map((c) => [c.id, c]))

  return (
    <Section title={`Portas (${ports.length})`}>
      <div className="grid grid-cols-8 gap-1">
        {ports.map((port) => {
          const cableId = p.analysis.portCable.get(portKey(d.id, port.n))
          const cable = cableId ? cables.get(cableId) : undefined
          const peerEnd = cable && (cable.a.deviceId === d.id && cable.a.port === port.n ? cable.b : cable.a)
          const peer = peerEnd && devices.get(peerEnd.deviceId)
          const sev = cableId ? (p.analysis.cableSeverity.get(cableId) ?? 'ok') : 'free'
          const peerModel = peer && p.models.get(peer.modelId)
          const powering = port.poe !== 'none' && peerModel && 'poeClass' in peerModel && peerModel.poeClass !== 'none'
          return (
            <button
              key={port.n}
              type="button"
              title={`Porta ${port.n} · ${fmtSpeed(port.speed)} ${port.media.toUpperCase()}${port.poe !== 'none' ? ` PoE ${port.poe}` : ''}${peer ? ` → ${peer.name} p${peerEnd!.port}` : ' · livre'}`}
              onPointerEnter={() => cableId && p.setHoverCable(cableId)}
              onPointerLeave={() => p.setHoverCable(null)}
              onClick={() => cableId && p.setSel({ kind: 'cable', id: cableId })}
              className={cn(
                'relative flex h-8 items-center justify-center rounded border text-[10px] font-medium',
                port.media === 'sfp' && 'rounded-none',
                {
                  free: 'bg-muted text-muted-foreground',
                  ok: 'border-green-600 bg-green-500/20',
                  info: 'border-green-600 bg-green-500/20',
                  warning: 'border-amber-500 bg-amber-400/30',
                  error: 'border-red-600 bg-red-500/30',
                }[sev],
                cableId && cableId === p.hoverCable && 'ring-2 ring-blue-500',
              )}
            >
              {port.n}
              {powering && <Zap className="absolute top-0 right-0 size-2.5 text-yellow-600" />}
            </button>
          )
        })}
      </div>
      <p className="text-muted-foreground text-xs">
        Cinza livre · verde ok · amarelo aviso · vermelho erro · quadrada = SFP · ⚡ alimentando
      </p>
    </Section>
  )
}

const DeviceInspector = (p: Props & { deviceId: string }) => {
  const d = p.doc.devices.find((x) => x.id === p.deviceId)!
  const m = p.models.get(d.modelId)
  const setDev = (fn: (x: Device) => void) => p.update((doc) => fn(doc.devices.find((x) => x.id === d.id)!))
  const hops = p.analysis.hops.get(d.id)
  const up = p.analysis.uplink.get(d.id)
  const used = p.analysis.poeUsed.get(d.id) ?? 0
  return (
    <>
      <Section title="Dispositivo">
        <TextField label="Nome" value={d.name} onChange={(v) => setDev((x) => (x.name = v))} />
        <p className="text-sm">
          {m ? `${m.vendor} ${m.model} · ${DEVICE_TYPE_LABEL[m.type]}` : <span className="text-red-600">Modelo removido do catálogo</span>}
        </p>
        <Pick
          label="Andar"
          value={d.floorId}
          options={Object.fromEntries(p.doc.floors.map((f) => [f.id, f.name]))}
          onChange={(v) => setDev((x) => (x.floorId = v))}
        />
        <dl className="grid grid-cols-2 gap-x-2 gap-y-1 text-xs">
          <dt className="text-muted-foreground">Saltos até o roteador</dt>
          <dd>{hops ?? '—'}</dd>
          {m && 'poeBudget' in m && m.poeBudget > 0 && (
            <>
              <dt className="text-muted-foreground">PoE usado</dt>
              <dd className={cn(used > m.poeBudget && 'font-semibold text-red-600')}>
                {used.toFixed(1)} / {m.poeBudget} W
              </dd>
            </>
          )}
          {m && 'poeClass' in m && (
            <>
              <dt className="text-muted-foreground">Consumo PoE</dt>
              <dd>{m.poeClass === 'none' ? 'fonte própria' : `${m.poeDraw} W (${m.poeClass})`}</dd>
            </>
          )}
          {up && (
            <>
              <dt className="text-muted-foreground">Downlinks / uplink</dt>
              <dd className={cn(up.ratio > 4 && 'font-semibold text-amber-600')}>
                {fmtSpeed(up.down)} / {fmtSpeed(up.up)} ({up.ratio.toFixed(1)}:1)
              </dd>
            </>
          )}
        </dl>
        <Button variant="ghost" size="sm" className="text-red-600" onClick={p.onDeleteSel}>
          <Trash2 /> Excluir dispositivo
        </Button>
      </Section>
      <PortPanel {...p} />
    </>
  )
}

const WallInspector = (p: Props & { wallId: string }) => {
  const w = p.floor.walls.find((x) => x.id === p.wallId)
  if (!w) return null
  const setWall = (fn: (x: Wall) => void) =>
    p.update((d) => fn(d.floors.find((f) => f.id === p.floor.id)!.walls.find((x) => x.id === w.id)!))
  return (
    <Section title="Parede">
      <NumField
        label="Comprimento (m)"
        value={+dist(w.a, w.b).toFixed(3)}
        min={0.01}
        onChange={(len) => {
          if (!(len > 0)) return
          const dir = direction(w.a, w.b)
          setWall((x) => (x.b = { x: x.a.x + dir.x * len, y: x.a.y + dir.y * len }))
        }}
      />
      <NumField label="Espessura (m)" value={w.thickness} min={0.001} onChange={(v) => v > 0 && setWall((x) => (x.thickness = v))} />
      <Pick
        label="Material"
        value={w.material}
        options={Object.fromEntries(Object.entries(WALL_MATERIALS).map(([k, v]) => [k, v.label])) as Record<WallMaterial, string>}
        onChange={(v) => setWall((x) => (x.material = v))}
      />
      <Button variant="ghost" size="sm" className="text-red-600" onClick={p.onDeleteSel}>
        <Trash2 /> Excluir parede
      </Button>
    </Section>
  )
}

const CableInspector = (p: Props & { cableId: string }) => {
  const c = p.doc.cables.find((x) => x.id === p.cableId)
  if (!c) return null
  const name = (id: string) => p.doc.devices.find((d) => d.id === id)?.name ?? '?'
  const estimated = p.analysis.cableLength.get(c.id)
  return (
    <Section title="Cabo">
      <p className="text-sm">
        {name(c.a.deviceId)} p{c.a.port} ↔ {name(c.b.deviceId)} p{c.b.port}
      </p>
      <div className="flex flex-col gap-1">
        <Label className="text-xs">Comprimento (m) — vazio = estimado</Label>
        <Input
          type="number"
          min={0.1}
          step="any"
          placeholder={estimated?.toFixed(1)}
          value={c.lengthOverride ?? ''}
          onChange={(e) => {
            const v = e.target.valueAsNumber
            p.update((d) => (d.cables.find((x) => x.id === c.id)!.lengthOverride = v > 0 ? v : null))
          }}
        />
        <p className="text-muted-foreground text-xs">Estimativa: distância em L + diferença de andar + 10% de folga.</p>
      </div>
      <Button variant="ghost" size="sm" className="text-red-600" onClick={p.onDeleteSel}>
        <Trash2 /> Excluir cabo
      </Button>
    </Section>
  )
}

export const SidePanel = (p: Props) => {
  const { sel, analysis } = p
  const counts = { error: 0, warning: 0, info: 0 }
  for (const a of analysis.alerts) counts[a.severity]++
  return (
    <aside className="flex h-full w-80 shrink-0 flex-col overflow-y-auto rounded-md border bg-card">
      {sel?.kind === 'device' ? (
        <DeviceInspector {...p} deviceId={sel.id} />
      ) : sel?.kind === 'wall' ? (
        <WallInspector {...p} wallId={sel.id} />
      ) : sel?.kind === 'cable' ? (
        <CableInspector {...p} cableId={sel.id} />
      ) : (
        <FloorSettings {...p} />
      )}
      <Section title={`Alertas · ${counts.error} erros · ${counts.warning} avisos`}>
        {!analysis.alerts.length && <p className="text-muted-foreground text-sm">Nenhum problema encontrado.</p>}
        <ul className="flex flex-col gap-1">
          {analysis.alerts.map((a, i) => (
            <li key={i}>
              <button
                type="button"
                className="hover:bg-accent flex w-full items-start gap-2 rounded p-1 text-left text-xs"
                onClick={() => p.onAlert(a)}
                onPointerEnter={() => a.target.kind === 'cable' && p.setHoverCable(a.target.id)}
                onPointerLeave={() => p.setHoverCable(null)}
              >
                {SEV_ICON[a.severity]}
                {a.message}
              </button>
            </li>
          ))}
        </ul>
      </Section>
    </aside>
  )
}
