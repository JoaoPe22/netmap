'use client'

import {
  type BuildingDoc,
  DEVICE_TYPE_LABEL,
  DEVICE_TYPES,
  type DeviceModel,
  type DeviceType,
  expandPorts,
  WALL_MATERIALS,
  type WallMaterial,
} from '@netmap/api/netmap'
import { HTTPError } from 'ky'
import { Cable, Hand, Plus, Ruler, Spline } from 'lucide-react'
import Link from 'next/link'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'

import { Pick } from '@/components/netmap/fields'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { api, type Building } from '@/lib/api'
import { type Alert, analyze, portKey } from '@/lib/netmap/analysis'
import type { Pt } from '@/lib/netmap/geometry'

import { Canvas, type Focus, type Sel, type Tool, TYPE_ICON } from './canvas'
import { SidePanel } from './side-panel'

const PREFIX: Record<DeviceType, string> = { switch: 'SW', router: 'RT', firewall: 'FW', ap: 'AP', camera: 'CAM' }
type SaveState = 'salvo' | 'pendente' | 'salvando' | 'erro' | 'conflito'

const Palette = ({ models }: { models: DeviceModel[] }) => {
  const [q, setQ] = useState('')
  const filtered = models.filter((m) => `${m.vendor} ${m.model}`.toLowerCase().includes(q.toLowerCase()))
  return (
    <aside className="flex h-full w-56 shrink-0 flex-col gap-2 overflow-y-auto rounded-md border bg-card p-2">
      <Input placeholder="Buscar no catálogo" value={q} onChange={(e) => setQ(e.target.value)} />
      <p className="text-muted-foreground text-xs">Arraste para a planta.</p>
      {DEVICE_TYPES.map((t) => {
        const list = filtered.filter((m) => m.type === t).sort((a, b) => a.vendor.localeCompare(b.vendor) || a.model.localeCompare(b.model))
        if (!list.length) return null
        const Icon = TYPE_ICON[t]
        return (
          <div key={t} className="flex flex-col gap-1">
            <h4 className="text-muted-foreground text-xs font-semibold uppercase">{DEVICE_TYPE_LABEL[t]}</h4>
            {list.map((m) => (
              <div
                key={m.id}
                draggable
                onDragStart={(e) => e.dataTransfer.setData('text/plain', m.id)}
                className="hover:bg-accent flex cursor-grab items-center gap-2 rounded border px-2 py-1 text-xs"
                title={`${m.vendor} ${m.model}`}
              >
                <Icon className="size-3.5 shrink-0" />
                <span className="truncate">
                  <span className="text-muted-foreground">{m.vendor}</span> {m.model}
                </span>
              </div>
            ))}
          </div>
        )
      })}
    </aside>
  )
}

export const Editor = ({ building, models }: { building: Building; models: DeviceModel[] }) => {
  const [doc, setDoc] = useState<BuildingDoc>(building.doc)
  const [name, setName] = useState(building.name)
  const [floorId, setFloorId] = useState(building.doc.floors[0].id)
  const [tool, setTool] = useState<Tool>('select')
  const [wallMaterial, setWallMaterial] = useState<WallMaterial>('alvenaria')
  const [sel, setSel] = useState<Sel>(null)
  const [hoverCable, setHoverCable] = useState<string | null>(null)
  const [focus, setFocus] = useState<Focus>(null)
  const [cableDraft, setCableDraft] = useState<{ a: string; b: string; pa: string; pb: string } | null>(null)
  const [calibDist, setCalibDist] = useState<{ world: number; value: string } | null>(null)
  const [saveState, setSaveState] = useState<SaveState>('salvo')

  const modelMap = useMemo(() => new Map(models.map((m) => [m.id, m])), [models])
  const analysis = useMemo(() => analyze(doc, modelMap), [doc, modelMap])
  const floor = doc.floors.find((f) => f.id === floorId) ?? doc.floors[0]

  // Toda edição passa por aqui: clona, aplica e marca para o autosave
  const update = useCallback((fn: (d: BuildingDoc) => void) => {
    setDoc((prev) => {
      const next = structuredClone(prev)
      fn(next)
      return next
    })
    setSaveState((s) => (s === 'conflito' ? s : 'pendente'))
  }, [])

  // ---------- Autosave 1 s após a última alteração ----------
  const latest = useRef({ doc, name })
  useEffect(() => {
    latest.current = { doc, name }
  })
  const version = useRef(building.version)
  const saving = useRef<Promise<void> | null>(null)

  const save = useCallback(async () => {
    if (saving.current) await saving.current
    const { doc, name } = latest.current
    setSaveState('salvando')
    saving.current = (async () => {
      try {
        const res = await api
          .put(`buildings/${building.id}`, { json: { doc, name: name.trim() || 'Sem nome', version: version.current } })
          .json<{ version: number }>()
        version.current = res.version
        // Se mudou algo durante o PUT, o efeito abaixo agenda outro
        setSaveState(latest.current.doc === doc && latest.current.name === name ? 'salvo' : 'pendente')
      } catch (e) {
        if (e instanceof HTTPError && e.response.status === 409) {
          setSaveState('conflito')
          toast.error('Outra pessoa alterou este prédio. Recarregue a página para ver a versão atual.', { duration: Infinity })
        } else {
          setSaveState('erro')
          toast.error('Falha ao salvar. Tentando de novo na próxima alteração.')
        }
      } finally {
        saving.current = null
      }
    })()
    await saving.current
  }, [building.id])

  useEffect(() => {
    if (saveState !== 'pendente') return
    const t = setTimeout(save, 1000)
    return () => clearTimeout(t)
  }, [doc, name, saveState, save])

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (saveState === 'pendente' || saveState === 'salvando' || saveState === 'erro') e.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [saveState])

  // ---------- Ações ----------
  const deleteSel = useCallback(() => {
    if (!sel) return
    update((d) => {
      if (sel.kind === 'wall') for (const f of d.floors) f.walls = f.walls.filter((w) => w.id !== sel.id)
      if (sel.kind === 'cable') d.cables = d.cables.filter((c) => c.id !== sel.id)
      if (sel.kind === 'device') {
        d.devices = d.devices.filter((x) => x.id !== sel.id)
        d.cables = d.cables.filter((c) => c.a.deviceId !== sel.id && c.b.deviceId !== sel.id)
      }
    })
    setSel(null)
  }, [sel, update])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, [role=dialog], [role=listbox]')) return
      if ((e.key === 'Delete' || e.key === 'Backspace') && sel && tool === 'select') deleteSel()
      const tools: Record<string, Tool> = { v: 'select', w: 'wall', c: 'cable', k: 'calibrate' }
      if (!e.ctrlKey && !e.metaKey && tools[e.key]) setTool(tools[e.key])
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [sel, tool, deleteSel])

  const onDropModel = (modelId: string, p: Pt) => {
    const m = modelMap.get(modelId)!
    const prefix = PREFIX[m.type]
    const used = new Set(doc.devices.map((d) => d.name))
    let n = 1
    while (used.has(`${prefix}-${n}`)) n++
    const id = crypto.randomUUID()
    update((d) => d.devices.push({ id, modelId, name: `${prefix}-${n}`, floorId: floor.id, x: p.x, y: p.y }))
    setSel({ kind: 'device', id })
    setTool('select')
  }

  const freePorts = (deviceId: string) => {
    const d = doc.devices.find((x) => x.id === deviceId)!
    const m = modelMap.get(d.modelId)
    return m ? expandPorts(m.ports).map((p) => ({ ...p, used: analysis.portCable.has(portKey(deviceId, p.n)) })) : []
  }

  const onCableEnds = (a: string, b: string) => {
    const first = (id: string) => String(freePorts(id).find((p) => !p.used)?.n ?? 1)
    setCableDraft({ a, b, pa: first(a), pb: first(b) })
  }

  const onAlert = (a: Alert) => {
    const cable = a.target.kind === 'cable' ? doc.cables.find((c) => c.id === a.target.id) : null
    const dev = doc.devices.find((d) => d.id === (cable ? cable.a.deviceId : a.target.id))
    setSel({ kind: a.target.kind, id: a.target.id })
    setTool('select')
    if (dev) {
      setFloorId(dev.floorId)
      setFocus({ x: dev.x, y: dev.y, n: Date.now() })
    }
  }

  const addFloor = () => {
    const id = crypto.randomUUID()
    update((d) => d.floors.push({ id, name: `${d.floors.length}º andar`, height: 3, background: null, walls: [] }))
    setFloorId(id)
  }

  const devName = (id: string) => doc.devices.find((d) => d.id === id)?.name
  const portOptions = (id: string) =>
    Object.fromEntries(
      freePorts(id).map((p) => [String(p.n), `Porta ${p.n} · ${p.speed >= 1000 ? `${p.speed / 1000}G` : `${p.speed}M`} ${p.media.toUpperCase()}${p.poe !== 'none' ? ` PoE ${p.poe}` : ''}${p.used ? ' (ocupada)' : ''}`]),
    )

  return (
    <div className="flex h-[calc(100svh-4.5rem)] flex-col gap-2 p-1">
      <header className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" asChild>
          <Link href="/">← Prédios</Link>
        </Button>
        <Input
          className="h-8 w-64 font-semibold"
          value={name}
          onChange={(e) => {
            setName(e.target.value)
            setSaveState((s) => (s === 'conflito' ? s : 'pendente'))
          }}
        />
        <ToggleGroup type="single" variant="outline" size="sm" value={tool} onValueChange={(v) => v && setTool(v as Tool)}>
          <ToggleGroupItem value="select" title="Selecionar / mover (V)">
            <Hand /> Selecionar
          </ToggleGroupItem>
          <ToggleGroupItem value="wall" title="Paredes (W)">
            <Spline /> Parede
          </ToggleGroupItem>
          <ToggleGroupItem value="cable" title="Cabo (C)">
            <Cable /> Cabo
          </ToggleGroupItem>
          <ToggleGroupItem value="calibrate" title="Calibrar escala da planta (K)">
            <Ruler /> Calibrar
          </ToggleGroupItem>
        </ToggleGroup>
        {tool === 'wall' && (
          <Pick
            className="h-8 w-44"
            value={wallMaterial}
            options={Object.fromEntries(Object.entries(WALL_MATERIALS).map(([k, v]) => [k, v.label])) as Record<WallMaterial, string>}
            onChange={setWallMaterial}
          />
        )}
        <span className="text-muted-foreground ml-auto text-xs">
          {{ salvo: 'Salvo', pendente: 'Alterações pendentes…', salvando: 'Salvando…', erro: 'Erro ao salvar', conflito: 'Conflito: recarregue' }[saveState]}
        </span>
      </header>

      <Tabs value={floor.id} onValueChange={setFloorId}>
        <TabsList>
          {doc.floors.map((f) => (
            <TabsTrigger key={f.id} value={f.id}>
              {f.name} <span className="text-muted-foreground text-xs">{f.height} m</span>
            </TabsTrigger>
          ))}
          <Button variant="ghost" size="icon" className="size-7" title="Novo andar" onClick={addFloor}>
            <Plus />
          </Button>
        </TabsList>
      </Tabs>

      <div className="flex min-h-0 flex-1 gap-2">
        <Palette models={models} />
        <div className="min-w-0 flex-1">
          <Canvas
            doc={doc}
            floor={floor}
            models={modelMap}
            analysis={analysis}
            tool={tool}
            wallMaterial={wallMaterial}
            sel={sel}
            setSel={setSel}
            hoverCable={hoverCable}
            setHoverCable={setHoverCable}
            update={update}
            onCableEnds={onCableEnds}
            onCalibrate={(world) => setCalibDist({ world, value: '' })}
            onDropModel={onDropModel}
            focus={focus}
          />
        </div>
        <SidePanel
          doc={doc}
          floor={floor}
          models={modelMap}
          analysis={analysis}
          sel={sel}
          setSel={setSel}
          hoverCable={hoverCable}
          setHoverCable={setHoverCable}
          update={update}
          onAlert={onAlert}
          onDeleteSel={deleteSel}
        />
      </div>

      <Dialog open={!!cableDraft} onOpenChange={(o) => !o && setCableDraft(null)}>
        <DialogContent>
          {cableDraft && (
            <form
              className="flex flex-col gap-4"
              onSubmit={(e) => {
                e.preventDefault()
                const id = crypto.randomUUID()
                update((d) =>
                  d.cables.push({
                    id,
                    a: { deviceId: cableDraft.a, port: +cableDraft.pa },
                    b: { deviceId: cableDraft.b, port: +cableDraft.pb },
                    lengthOverride: null,
                  }),
                )
                setCableDraft(null)
                setSel({ kind: 'cable', id })
              }}
            >
              <DialogHeader>
                <DialogTitle>Novo cabo</DialogTitle>
              </DialogHeader>
              <Pick label={`Origem: ${devName(cableDraft.a)}`} value={cableDraft.pa} options={portOptions(cableDraft.a)} onChange={(pa) => setCableDraft({ ...cableDraft, pa })} />
              <Pick label={`Destino: ${devName(cableDraft.b)}`} value={cableDraft.pb} options={portOptions(cableDraft.b)} onChange={(pb) => setCableDraft({ ...cableDraft, pb })} />
              <DialogFooter>
                <Button type="submit" variant="secondary">
                  Conectar
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!calibDist} onOpenChange={(o) => !o && setCalibDist(null)}>
        <DialogContent>
          {calibDist && (
            <form
              className="flex flex-col gap-4"
              onSubmit={(e) => {
                e.preventDefault()
                const real = parseFloat(calibDist.value.replace(',', '.'))
                if (!(real > 0) || !(calibDist.world > 0)) return
                // escala nova = escala atual × (distância real / distância medida)
                update((d) => {
                  const bg = d.floors.find((f) => f.id === floor.id)!.background!
                  bg.metersPerPixel *= real / calibDist.world
                })
                setCalibDist(null)
                setTool('select')
              }}
            >
              <DialogHeader>
                <DialogTitle>Calibrar escala</DialogTitle>
              </DialogHeader>
              <div className="flex flex-col gap-1">
                <Label>Distância real entre os dois pontos (m)</Label>
                <Input autoFocus inputMode="decimal" value={calibDist.value} onChange={(e) => setCalibDist({ ...calibDist, value: e.target.value })} />
              </div>
              <DialogFooter>
                <Button type="submit" variant="secondary">
                  Aplicar
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
