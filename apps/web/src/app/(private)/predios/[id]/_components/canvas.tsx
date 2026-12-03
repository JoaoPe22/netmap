'use client'

// Planta em SVG: tudo em metros dentro de um <g> com translate/scale, então as
// linhas ficam nítidas em qualquer zoom (traços com non-scaling-stroke).
import {
  type BuildingDoc,
  type DeviceModel,
  type DeviceType,
  type Floor,
  WALL_MATERIALS,
  type WallMaterial,
} from '@netmap/api/netmap'
import { Cctv, Network, Router, Shield, Wifi } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import type { Analysis } from '@/lib/netmap/analysis'
import { direction, dist, type Pt, snapPoint, wallEnd } from '@/lib/netmap/geometry'

export type Sel = { kind: 'wall' | 'device' | 'cable'; id: string } | null
export type Tool = 'select' | 'wall' | 'cable' | 'calibrate'
export type Focus = { x: number; y: number; n: number } | null

export const TYPE_ICON: Record<DeviceType, typeof Wifi> = {
  switch: Network,
  router: Router,
  firewall: Shield,
  ap: Wifi,
  camera: Cctv,
}
const COLOR = { error: '#ef4444', warning: '#f59e0b', info: '#64748b', ok: '#22c55e', active: '#3b82f6' }
const SNAP_PX = 10

type Drag = { kind: 'pan'; sx: number; sy: number; tx: number; ty: number } | { kind: 'device'; id: string; dx: number; dy: number }

export type CanvasProps = {
  doc: BuildingDoc
  floor: Floor
  models: Map<string, DeviceModel>
  analysis: Analysis
  tool: Tool
  wallMaterial: WallMaterial
  sel: Sel
  setSel: (s: Sel) => void
  hoverCable: string | null
  setHoverCable: (id: string | null) => void
  update: (fn: (d: BuildingDoc) => void) => void
  onCableEnds: (a: string, b: string) => void
  onCalibrate: (worldDist: number) => void
  onDropModel: (modelId: string, p: Pt) => void
  focus: Focus
}

export const Canvas = (p: CanvasProps) => {
  const { doc, floor, tool, analysis } = p
  const svgRef = useRef<SVGSVGElement>(null)
  const [size, setSize] = useState({ w: 800, h: 600 })
  const [view, setView] = useState({ tx: 40, ty: 40, s: 20 }) // s = px por metro
  const [cursor, setCursor] = useState<Pt>({ x: 0, y: 0 })
  const [free, setFree] = useState(false) // Shift solta o ângulo
  const [wallStart, setWallStart] = useState<Pt | null>(null)
  const [typed, setTyped] = useState('')
  const [cableFrom, setCableFrom] = useState<string | null>(null)
  const [calib, setCalib] = useState<Pt | null>(null)
  const drag = useRef<Drag | null>(null)

  const tol = SNAP_PX / view.s
  const walls = floor.walls
  const preview = wallStart ? wallEnd(wallStart, cursor, walls, free, tol) : null

  // Troca de ferramenta/andar zera o que estava em andamento (ajuste no render,
  // não em efeito, para não renderizar duas vezes)
  const ctx = `${tool}|${floor.id}`
  const [prevCtx, setPrevCtx] = useState(ctx)
  if (ctx !== prevCtx) {
    setPrevCtx(ctx)
    setWallStart(null)
    setTyped('')
    setCableFrom(null)
    setCalib(null)
  }

  // Clique num alerta centraliza o item
  const [prevFocus, setPrevFocus] = useState<Focus>(null)
  if (p.focus !== prevFocus) {
    setPrevFocus(p.focus)
    if (p.focus) setView({ ...view, tx: size.w / 2 - p.focus.x * view.s, ty: size.h / 2 - p.focus.y * view.s })
  }

  useEffect(() => {
    const el = svgRef.current!
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }))
    ro.observe(el)
    // wheel precisa de passive: false para impedir o scroll da página
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      const mx = e.clientX - r.left
      const my = e.clientY - r.top
      setView((v) => {
        const s = Math.min(500, Math.max(0.5, v.s * Math.exp(-e.deltaY * 0.0015)))
        return { s, tx: mx - ((mx - v.tx) / v.s) * s, ty: my - ((my - v.ty) / v.s) * s }
      })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      ro.disconnect()
      el.removeEventListener('wheel', onWheel)
    }
  }, [])

  const addWall = (a: Pt, b: Pt) => {
    if (dist(a, b) < 0.01) return
    const { thickness } = WALL_MATERIALS[p.wallMaterial]
    p.update((d) => {
      d.floors
        .find((f) => f.id === floor.id)!
        .walls.push({ id: crypto.randomUUID(), a, b, thickness, material: p.wallMaterial })
    })
  }

  // Teclado do desenho de parede: número + Enter cria a parede com esse comprimento
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, [role=dialog]')) return
      if (e.key === 'Shift') setFree(true)
      if (e.key === 'Escape') {
        setWallStart(null)
        setTyped('')
        setCableFrom(null)
        setCalib(null)
      }
      if (tool !== 'wall' || !wallStart) return
      if (/^[0-9.,]$/.test(e.key)) setTyped((t) => t + (e.key === ',' ? '.' : e.key))
      else if (e.key === 'Backspace' && typed) {
        e.preventDefault()
        setTyped((t) => t.slice(0, -1))
      } else if (e.key === 'Enter') {
        const len = parseFloat(typed)
        if (!(len > 0)) return
        const dir = preview && dist(preview, wallStart) > 1e-6 ? direction(wallStart, preview) : { x: 1, y: 0 }
        const end = { x: wallStart.x + dir.x * len, y: wallStart.y + dir.y * len }
        addWall(wallStart, end)
        setWallStart(end)
        setTyped('')
      }
    }
    const onKeyUp = (e: KeyboardEvent) => e.key === 'Shift' && setFree(false)
    window.addEventListener('keydown', onKey)
    window.addEventListener('keyup', onKeyUp)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('keyup', onKeyUp)
    }
  })

  const toWorld = (e: { clientX: number; clientY: number }): Pt => {
    const r = svgRef.current!.getBoundingClientRect()
    return { x: (e.clientX - r.left - view.tx) / view.s, y: (e.clientY - r.top - view.ty) / view.s }
  }

  const onPointerDown = (e: React.PointerEvent) => {
    const pt = toWorld(e)
    svgRef.current!.setPointerCapture(e.pointerId)
    if (e.button === 1 || (e.button === 0 && tool === 'select')) {
      drag.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, tx: view.tx, ty: view.ty }
      if (e.button === 0) p.setSel(null)
      return
    }
    if (e.button !== 0) return
    if (tool === 'wall') {
      if (!wallStart) setWallStart(snapPoint(pt, walls, tol) ?? pt)
      else {
        addWall(wallStart, preview!)
        setWallStart(preview)
        setTyped('')
      }
    } else if (tool === 'calibrate' && floor.background) {
      if (!calib) setCalib(pt)
      else {
        p.onCalibrate(dist(calib, pt))
        setCalib(null)
      }
    } else if (tool === 'cable') setCableFrom(null)
  }

  const onDevicePointerDown = (e: React.PointerEvent, id: string) => {
    if (e.button !== 0 || (tool !== 'select' && tool !== 'cable')) return
    e.stopPropagation()
    if (tool === 'cable') {
      if (!cableFrom) setCableFrom(id)
      else if (cableFrom !== id) {
        p.onCableEnds(cableFrom, id)
        setCableFrom(null)
      }
      return
    }
    svgRef.current!.setPointerCapture(e.pointerId)
    const d = doc.devices.find((x) => x.id === id)!
    const pt = toWorld(e)
    drag.current = { kind: 'device', id, dx: pt.x - d.x, dy: pt.y - d.y }
    p.setSel({ kind: 'device', id })
  }

  const selectOnly = (kind: 'wall' | 'cable', id: string) => (e: React.PointerEvent) => {
    if (e.button !== 0 || tool !== 'select') return
    e.stopPropagation()
    p.setSel({ kind, id })
  }

  const onPointerMove = (e: React.PointerEvent) => {
    const pt = toWorld(e)
    setCursor(pt)
    setFree(e.shiftKey)
    const dr = drag.current
    if (dr?.kind === 'pan') setView((v) => ({ ...v, tx: dr.tx + e.clientX - dr.sx, ty: dr.ty + e.clientY - dr.sy }))
    if (dr?.kind === 'device')
      p.update((d) => {
        const dev = d.devices.find((x) => x.id === dr.id)!
        dev.x = pt.x - dr.dx
        dev.y = pt.y - dr.dy
      })
  }

  // ---------- desenho ----------
  const { tx, ty, s } = view
  const px = (n: number) => n / s // n pixels de tela em metros
  const step = [0.5, 1, 2, 5, 10, 20, 50, 100].find((g) => g * s >= 25) ?? 100
  const x0 = Math.floor(-tx / s / step) * step
  const y0 = Math.floor(-ty / s / step) * step
  const grid: React.ReactNode[] = []
  for (let x = x0; x < (size.w - tx) / s; x += step)
    grid.push(<line key={`x${x}`} x1={x} x2={x} y1={y0} y2={(size.h - ty) / s} />)
  for (let y = y0; y < (size.h - ty) / s; y += step)
    grid.push(<line key={`y${y}`} y1={y} y2={y} x1={x0} x2={(size.w - tx) / s} />)

  const devices = new Map(doc.devices.map((d) => [d.id, d]))
  const floorName = new Map(doc.floors.map((f) => [f.id, f.name]))
  const ns = { vectorEffect: 'non-scaling-stroke' as const }

  const label = (pt: Pt, text: string, color = 'currentColor') => (
    <text x={pt.x} y={pt.y} fontSize={px(11)} textAnchor="middle" fill={color} stroke="var(--background)" strokeWidth={px(3)} paintOrder="stroke" style={{ pointerEvents: 'none' }}>
      {text}
    </text>
  )

  const cursorClass = { select: 'cursor-grab', wall: 'cursor-crosshair', cable: 'cursor-pointer', calibrate: 'cursor-crosshair' }[tool]

  return (
    <div className="relative h-full w-full overflow-hidden rounded-md border bg-white dark:bg-neutral-900">
      <svg
        ref={svgRef}
        className={`h-full w-full touch-none select-none ${cursorClass}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={() => (drag.current = null)}
        onDoubleClick={() => setWallStart(null)}
        onContextMenu={(e) => e.preventDefault()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          const id = e.dataTransfer.getData('text/plain')
          if (p.models.has(id)) p.onDropModel(id, toWorld(e))
        }}
      >
        <g transform={`translate(${tx} ${ty}) scale(${s})`}>
          {floor.background && (
            <image
              href={floor.background.src}
              x={0}
              y={0}
              width={floor.background.width * floor.background.metersPerPixel}
              height={floor.background.height * floor.background.metersPerPixel}
              opacity={floor.background.opacity}
              preserveAspectRatio="none"
              style={{ pointerEvents: 'none' }}
            />
          )}
          <g stroke="currentColor" strokeOpacity={0.08} strokeWidth={1} {...ns}>
            {grid}
          </g>

          {/* Paredes */}
          {walls.map((w) => {
            const selected = p.sel?.kind === 'wall' && p.sel.id === w.id
            return (
              <g key={w.id} onPointerDown={selectOnly('wall', w.id)}>
                <line x1={w.a.x} y1={w.a.y} x2={w.b.x} y2={w.b.y} stroke="transparent" strokeWidth={12} {...ns} />
                <line
                  x1={w.a.x}
                  y1={w.a.y}
                  x2={w.b.x}
                  y2={w.b.y}
                  stroke={selected ? COLOR.active : w.material === 'vidro' ? '#38bdf8' : 'currentColor'}
                  strokeOpacity={selected ? 1 : 0.75}
                  strokeWidth={Math.max(w.thickness, px(2))}
                  strokeLinecap="square"
                />
                {(selected || s > 25) && label({ x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 - px(6) }, `${dist(w.a, w.b).toFixed(2)} m`)}
              </g>
            )
          })}

          {/* Cabos */}
          {doc.cables.map((c) => {
            const a = devices.get(c.a.deviceId)
            const b = devices.get(c.b.deviceId)
            if (!a || !b || (a.floorId !== floor.id && b.floorId !== floor.id)) return null
            const active = p.hoverCable === c.id || (p.sel?.kind === 'cable' && p.sel.id === c.id)
            const color = active ? COLOR.active : COLOR[analysis.cableSeverity.get(c.id) ?? 'ok']
            const events = {
              onPointerDown: selectOnly('cable', c.id),
              onPointerEnter: () => p.setHoverCable(c.id),
              onPointerLeave: () => p.setHoverCable(null),
            }
            if (a.floorId !== b.floorId) {
              // Cabo que sobe/desce de andar: só um toco com o destino
              const [here, other] = a.floorId === floor.id ? [a, b] : [b, a]
              const end = { x: here.x + px(30), y: here.y - px(30) }
              return (
                <g key={c.id} {...events}>
                  <line x1={here.x} y1={here.y} x2={end.x} y2={end.y} stroke={color} strokeWidth={active ? 3 : 2} strokeDasharray="4 3" {...ns} />
                  {label({ x: end.x, y: end.y - px(4) }, `↕ ${other.name} (${floorName.get(other.floorId)})`, color)}
                </g>
              )
            }
            const d = `M${a.x} ${a.y} L${b.x} ${a.y} L${b.x} ${b.y}`
            return (
              <g key={c.id} {...events}>
                <path d={d} fill="none" stroke="transparent" strokeWidth={10} {...ns} />
                <path d={d} fill="none" stroke={color} strokeWidth={active ? 3.5 : 2} {...ns} />
              </g>
            )
          })}

          {/* Dispositivos */}
          {doc.devices
            .filter((d) => d.floorId === floor.id)
            .map((d) => {
              const m = p.models.get(d.modelId)
              const Icon = m ? TYPE_ICON[m.type] : Shield
              const selected = (p.sel?.kind === 'device' && p.sel.id === d.id) || cableFrom === d.id
              const r = px(12)
              return (
                <g key={d.id} onPointerDown={(e) => onDevicePointerDown(e, d.id)} className="cursor-pointer">
                  <circle cx={d.x} cy={d.y} r={r} fill="var(--background)" stroke={selected ? COLOR.active : m ? 'currentColor' : COLOR.error} strokeWidth={selected ? 3 : 1.5} {...ns} />
                  <Icon x={d.x - r * 0.65} y={d.y - r * 0.65} width={r * 1.3} height={r * 1.3} />
                  {label({ x: d.x, y: d.y + r + px(12) }, d.name)}
                </g>
              )
            })}

          {/* Desenho em andamento */}
          {wallStart && preview && (
            <>
              <line x1={wallStart.x} y1={wallStart.y} x2={preview.x} y2={preview.y} stroke={COLOR.active} strokeWidth={2} strokeDasharray="6 4" {...ns} />
              <circle cx={preview.x} cy={preview.y} r={px(4)} fill={COLOR.active} />
              {label({ x: (wallStart.x + preview.x) / 2, y: (wallStart.y + preview.y) / 2 - px(8) }, `${dist(wallStart, preview).toFixed(2)} m`, COLOR.active)}
            </>
          )}
          {tool === 'wall' && !wallStart && (() => {
            const sp = snapPoint(cursor, walls, tol)
            return sp && <circle cx={sp.x} cy={sp.y} r={px(5)} fill="none" stroke={COLOR.active} strokeWidth={2} {...ns} />
          })()}
          {calib && (
            <>
              <line x1={calib.x} y1={calib.y} x2={cursor.x} y2={cursor.y} stroke="#d946ef" strokeWidth={2} {...ns} />
              <circle cx={calib.x} cy={calib.y} r={px(4)} fill="#d946ef" />
            </>
          )}
        </g>
      </svg>

      <div className="text-muted-foreground pointer-events-none absolute bottom-2 left-2 rounded bg-white/80 px-2 py-1 font-mono text-xs dark:bg-black/60">
        {cursor.x.toFixed(2)}, {cursor.y.toFixed(2)} m · grade {step} m
        {tool === 'wall' && (wallStart ? ` · comprimento: ${typed || '_'} m (Enter) · Shift solta o ângulo · Esc termina` : ' · clique no ponto inicial')}
        {tool === 'cable' && (cableFrom ? ' · clique no dispositivo de destino' : ' · clique no dispositivo de origem')}
        {tool === 'calibrate' && (floor.background ? (calib ? ' · clique no 2º ponto' : ' · clique no 1º ponto de uma distância conhecida') : ' · suba uma planta de fundo primeiro')}
      </div>
    </div>
  )
}
