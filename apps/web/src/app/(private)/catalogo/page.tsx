'use client'

import {
  BANDS,
  DEVICE_TYPE_LABEL,
  type DeviceModel,
  type DeviceType,
  type ModelSpec,
  modelSpecSchema,
  type PortGroup,
  WIFI_STANDARDS,
} from '@netmap/api/netmap'
import { Pencil, Plus, Trash2, Upload, X } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { z } from 'zod'

import { fmtSpeed, NumField, Pick, TextField } from '@/components/netmap/fields'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { api, readFile, saveModel, useApiMutation, useModels } from '@/lib/api'

const ALL = '__all'
const SPEEDS = ['10', '100', '1000', '2500', '5000', '10000', '25000', '40000', '100000'] as const
const POE_LABEL = { none: 'Sem PoE', af: 'af (15,4 W)', at: 'at (30 W)', bt: 'bt (90 W)' }

type Draft = ModelSpec & { id?: string }

const portsSummary = (ports: PortGroup[]) =>
  ports
    .map(
      (p) =>
        `${p.count}× ${fmtSpeed(p.speed)} ${p.media === 'sfp' ? 'SFP' : 'RJ45'}${p.poe !== 'none' ? ` PoE ${p.poe}` : ''}`,
    )
    .join(' + ')

const details = (m: ModelSpec) => {
  if (m.type === 'ap') return m.radios.map((r) => `${r.band}G ${r.standard} ${r.streams}×${r.streams}`).join(' · ')
  if (m.type === 'camera') return `${m.fovH}° · ${m.range} m · ${m.resolution}`
  return ''
}

const poeInfo = (m: ModelSpec) =>
  m.type === 'ap' || m.type === 'camera'
    ? m.poeClass === 'none'
      ? 'fonte própria'
      : `consome ${m.poeDraw} W (${m.poeClass})`
    : m.poeBudget
      ? `orçamento ${m.poeBudget} W`
      : '—'

// Ao trocar o tipo no formulário, mantém fabricante/modelo/portas e completa o resto
const retype = (d: Draft, type: DeviceType): Draft => {
  const base = { id: d.id, vendor: d.vendor, model: d.model, ports: d.ports }
  if (type === 'ap')
    return {
      ...base,
      type,
      poeClass: 'at',
      poeDraw: 15,
      radios: [
        { band: '2.4', standard: 'ax', txPower: 20, antennaGain: 4, streams: 2 },
        { band: '5', standard: 'ax', txPower: 23, antennaGain: 5, streams: 2 },
      ],
    }
  if (type === 'camera')
    return { ...base, type, poeClass: 'af', poeDraw: 5, fovH: 90, range: 30, resolution: '4MP' }
  return { ...base, type, poeBudget: 0 }
}

const blank = (): Draft =>
  retype({ type: 'switch', vendor: '', model: '', ports: [{ count: 8, speed: 1000, media: 'rj45', poe: 'none' }], poeBudget: 0 }, 'switch')

const ModelForm = ({ draft, onClose }: { draft: Draft; onClose: () => void }) => {
  const [d, setD] = useState<Draft>(draft)
  const set = (patch: Partial<Draft>) => setD((cur) => ({ ...cur, ...patch }) as Draft)
  const save = useApiMutation('models', saveModel)
  const setPort = (i: number, patch: Partial<PortGroup>) =>
    set({ ports: d.ports.map((p, j) => (j === i ? { ...p, ...patch } : p)) })

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const { id, ...spec } = d
    const parsed = modelSpecSchema.safeParse(spec)
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      toast.error(`${issue.path.join('.') || 'Modelo'}: ${issue.message}`)
      return
    }
    await save.mutateAsync({ ...parsed.data, id })
    onClose()
  }

  return (
    <form onSubmit={submit} className="flex max-h-[80vh] flex-col gap-4 overflow-y-auto pr-1">
      <DialogHeader>
        <DialogTitle>{d.id ? 'Editar modelo' : 'Novo modelo'}</DialogTitle>
      </DialogHeader>
      <div className="grid grid-cols-3 gap-2">
        <Pick label="Tipo" value={d.type} options={DEVICE_TYPE_LABEL} onChange={(t) => setD(retype(d, t))} />
        <TextField label="Fabricante" value={d.vendor} onChange={(vendor) => set({ vendor })} />
        <TextField label="Modelo" value={d.model} onChange={(model) => set({ model })} />
      </div>

      <section className="flex flex-col gap-2">
        <Label>Portas (numeradas em sequência, grupo a grupo)</Label>
        {d.ports.map((p, i) => (
          <div key={i} className="grid grid-cols-[5rem_1fr_1fr_1fr_auto] items-end gap-2">
            <NumField label="Qtd." step={1} min={1} value={p.count} onChange={(count) => setPort(i, { count })} />
            <Pick
              label="Velocidade"
              value={String(p.speed) as (typeof SPEEDS)[number]}
              options={Object.fromEntries(SPEEDS.map((s) => [s, fmtSpeed(+s)])) as Record<(typeof SPEEDS)[number], string>}
              onChange={(s) => setPort(i, { speed: +s })}
            />
            <Pick label="Mídia" value={p.media} options={{ rj45: 'RJ45', sfp: 'SFP' }} onChange={(media) => setPort(i, { media })} />
            <Pick
              label={d.type === 'ap' || d.type === 'camera' ? 'PoE fornecido' : 'PoE'}
              value={p.poe}
              options={POE_LABEL}
              onChange={(poe) => setPort(i, { poe })}
            />
            <Button type="button" size="icon" variant="ghost" title="Remover grupo" disabled={d.ports.length === 1} onClick={() => set({ ports: d.ports.filter((_, j) => j !== i) })}>
              <X />
            </Button>
          </div>
        ))}
        <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => set({ ports: [...d.ports, { count: 1, speed: 1000, media: 'rj45', poe: 'none' }] })}>
          <Plus /> Grupo de portas
        </Button>
      </section>

      {d.type === 'ap' || d.type === 'camera' ? (
        <div className="grid grid-cols-3 gap-2">
          <Pick label="PoE exigido" value={d.poeClass} options={POE_LABEL} onChange={(poeClass) => set({ poeClass })} />
          <NumField label="Consumo (W)" value={d.poeDraw} onChange={(poeDraw) => set({ poeDraw })} />
        </div>
      ) : (
        <NumField className="w-40" label="Orçamento PoE (W)" value={d.poeBudget} onChange={(poeBudget) => set({ poeBudget })} />
      )}

      {d.type === 'ap' && (
        <section className="flex flex-col gap-2">
          <Label>Rádios</Label>
          {d.radios.map((r, i) => {
            const setRadio = (patch: Partial<typeof r>) =>
              set({ radios: d.radios.map((x, j) => (j === i ? { ...x, ...patch } : x)) })
            return (
              <div key={i} className="grid grid-cols-[1fr_1fr_1fr_1fr_1fr_auto] items-end gap-2">
                <Pick label="Banda (GHz)" value={r.band} options={BANDS} onChange={(band) => setRadio({ band })} />
                <Pick label="Padrão" value={r.standard} options={Object.fromEntries(WIFI_STANDARDS.map((s) => [s, `802.11${s}`])) as Record<(typeof WIFI_STANDARDS)[number], string>} onChange={(standard) => setRadio({ standard })} />
                <NumField label="Potência (dBm)" value={r.txPower} onChange={(txPower) => setRadio({ txPower })} />
                <NumField label="Ganho (dBi)" value={r.antennaGain} onChange={(antennaGain) => setRadio({ antennaGain })} />
                <NumField label="Streams" step={1} min={1} value={r.streams} onChange={(streams) => setRadio({ streams })} />
                <Button type="button" size="icon" variant="ghost" title="Remover rádio" disabled={d.radios.length === 1} onClick={() => set({ radios: d.radios.filter((_, j) => j !== i) })}>
                  <X />
                </Button>
              </div>
            )
          })}
          <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => set({ radios: [...d.radios, { band: '6', standard: 'ax', txPower: 23, antennaGain: 5, streams: 2 }] })}>
            <Plus /> Rádio
          </Button>
        </section>
      )}

      {d.type === 'camera' && (
        <div className="grid grid-cols-3 gap-2">
          <NumField label="FOV horizontal (°)" value={d.fovH} onChange={(fovH) => set({ fovH })} />
          <NumField label="Alcance (m)" value={d.range} onChange={(range) => set({ range })} />
          <TextField label="Resolução" value={d.resolution} onChange={(resolution) => set({ resolution })} />
        </div>
      )}

      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancelar
        </Button>
        <Button type="submit" variant="secondary" disabled={save.isPending}>
          Salvar
        </Button>
      </DialogFooter>
    </form>
  )
}

const CatalogPage = () => {
  const { data, isLoading } = useModels()
  const [vendor, setVendor] = useState(ALL)
  const [type, setType] = useState<DeviceType | typeof ALL>(ALL)
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState<Draft | null>(null)
  const [toDelete, setToDelete] = useState<DeviceModel | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const remove = useApiMutation('models', (id: string) => api.delete(`models/${id}`))
  const importModels = useApiMutation('models', (models: ModelSpec[]) =>
    api.post('models/import', { json: models }).json<{ imported: number }>(),
  )

  const vendors = useMemo(() => [...new Set(data?.map((m) => m.vendor))].sort(), [data])
  const rows = useMemo(() => {
    const q = search.toLowerCase()
    return (data ?? [])
      .filter((m) => (vendor === ALL || m.vendor === vendor) && (type === ALL || m.type === type) && (!q || `${m.vendor} ${m.model}`.toLowerCase().includes(q)))
      .sort((a, b) => a.vendor.localeCompare(b.vendor) || a.type.localeCompare(b.type) || a.model.localeCompare(b.model))
  }, [data, vendor, type, search])

  const onImport = async (file?: File) => {
    if (!file) return
    try {
      const json = JSON.parse(await readFile(file, 'text'))
      // Aceita a lista pura ou o export de um prédio ({ models: [...] })
      const list = Array.isArray(json) ? json : json?.models
      // z.object descarta o `id` que vier junto
      const parsed = z.array(modelSpecSchema).min(1).safeParse(list)
      if (!parsed.success) {
        const issue = parsed.error.issues[0]
        toast.error(`Item ${issue.path.join('.')}: ${issue.message}`)
        return
      }
      const { imported } = await importModels.mutateAsync(parsed.data)
      toast.success(`${imported} modelos importados.`)
    } catch {
      toast.error('JSON inválido.')
    } finally {
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  return (
    <main className="p-1">
      <Card className="w-full">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-2xl">Catálogo</CardTitle>
          <div className="flex flex-wrap gap-2">
            <Input className="w-48" placeholder="Buscar modelo" value={search} onChange={(e) => setSearch(e.target.value)} />
            <Pick className="w-44" value={vendor} options={{ [ALL]: 'Todos os fabricantes', ...Object.fromEntries(vendors.map((v) => [v, v])) }} onChange={setVendor} />
            <Pick className="w-40" value={type} options={{ [ALL]: 'Todos os tipos', ...DEVICE_TYPE_LABEL } as Record<DeviceType | typeof ALL, string>} onChange={setType} />
            <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => onImport(e.target.files?.[0])} />
            <Button variant="outline" onClick={() => fileRef.current?.click()} disabled={importModels.isPending} title="Lista JSON de modelos no mesmo formato do formulário">
              <Upload /> Importar
            </Button>
            <Button variant="secondary" onClick={() => setEditing(blank())}>
              <Plus /> Novo modelo
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <Skeleton className="h-60" />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Fabricante</TableHead>
                  <TableHead>Modelo</TableHead>
                  <TableHead>Tipo</TableHead>
                  <TableHead>Portas</TableHead>
                  <TableHead>PoE</TableHead>
                  <TableHead>Detalhes</TableHead>
                  <TableHead className="w-0" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((m) => (
                  <TableRow key={m.id}>
                    <TableCell>{m.vendor}</TableCell>
                    <TableCell className="font-medium">{m.model}</TableCell>
                    <TableCell>
                      <Badge variant="outline">{DEVICE_TYPE_LABEL[m.type]}</Badge>
                    </TableCell>
                    <TableCell className="text-xs whitespace-normal">{portsSummary(m.ports)}</TableCell>
                    <TableCell className="text-xs">{poeInfo(m)}</TableCell>
                    <TableCell className="text-xs">{details(m)}</TableCell>
                    <TableCell className="flex gap-1">
                      <Button size="icon" variant="ghost" title="Editar" onClick={() => setEditing(m)}>
                        <Pencil />
                      </Button>
                      <Button size="icon" variant="ghost" title="Excluir" onClick={() => setToDelete(m)}>
                        <Trash2 />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
                {!rows.length && (
                  <TableRow>
                    <TableCell colSpan={7} className="text-muted-foreground py-8 text-center">
                      Nenhum modelo com esses filtros.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="sm:max-w-3xl">
          {editing && <ModelForm key={editing.id ?? 'new'} draft={editing} onClose={() => setEditing(null)} />}
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Excluir {toDelete?.vendor} {toDelete?.model}?
            </AlertDialogTitle>
          </AlertDialogHeader>
          <p className="text-muted-foreground text-sm">
            Dispositivos já posicionados com este modelo ficam sem especificação e aparecem nos alertas.
          </p>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => toDelete && remove.mutate(toDelete.id)}>
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  )
}

export default CatalogPage
