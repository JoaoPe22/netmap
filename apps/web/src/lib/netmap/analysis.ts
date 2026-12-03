// Análise de gargalos do prédio: função pura sobre o documento + catálogo.
// Sem aliases `@/`, para rodar direto no `node --test` (analysis.test.ts).
import {
  type BuildingDoc,
  type Cable,
  type Device,
  type DeviceModel,
  expandPorts,
  POE_RANK,
  type Port,
} from '@netmap/api/netmap'

export type Severity = 'error' | 'warning' | 'info'
export type Target = { kind: 'device' | 'cable'; id: string }
export type Alert = { severity: Severity; message: string; target: Target }

export type Analysis = {
  alerts: Alert[]
  hops: Map<string, number> // saltos até o roteador
  uplink: Map<string, { up: number; down: number; ratio: number }> // por switch
  poeUsed: Map<string, number> // W consumidos por dispositivo PSE
  cableLength: Map<string, number> // m (manual ou estimado)
  portCable: Map<string, string> // `${deviceId}:${porta}` -> cableId
  cableSeverity: Map<string, Severity>
}

export const COPPER_MAX = 100
export const COPPER_WARN = 90
export const MAX_HOPS = 7 // diâmetro padrão do STP
// ponytail: limiar fixo de sobreinscrição; virar configuração se cada rede pedir um diferente
export const OVERSUB_WARN = 4

export const portKey = (deviceId: string, port: number) => `${deviceId}:${port}`

const floorElevations = (doc: BuildingDoc) => {
  const elev = new Map<string, number>()
  let z = 0
  for (const f of doc.floors) {
    elev.set(f.id, z)
    z += f.height
  }
  return elev
}

// Distância em L (|dx| + |dy|) + diferença de altura entre andares + 10% de folga
export const estimateCableLength = (a: Device, b: Device, elev: Map<string, number>) => {
  const dz = Math.abs((elev.get(a.floorId) ?? 0) - (elev.get(b.floorId) ?? 0))
  return (Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + dz) * 1.1
}

const fmt = (mbps: number) => (mbps >= 1000 ? `${+(mbps / 1000).toFixed(1)}G` : `${mbps}M`)

export const analyze = (doc: BuildingDoc, models: Map<string, DeviceModel>): Analysis => {
  const alerts: Alert[] = []
  const add = (severity: Severity, message: string, kind: Target['kind'], id: string) =>
    alerts.push({ severity, message, target: { kind, id } })

  const devices = new Map(doc.devices.map((d) => [d.id, d]))
  const ports = new Map<string, Port[]>()
  for (const d of doc.devices) {
    const m = models.get(d.modelId)
    if (!m) add('error', `${d.name}: modelo não existe mais no catálogo`, 'device', d.id)
    ports.set(d.id, m ? expandPorts(m.ports) : [])
  }

  const elev = floorElevations(doc)
  const cableLength = new Map<string, number>()
  const portCable = new Map<string, string>()
  const poeUsed = new Map<string, number>()
  const adj = new Map<string, { peer: string; cable: Cable; speed: number }[]>()
  const connected = new Set<string>()
  type Valid = { cable: Cable; da: Device; db: Device; pa: Port; pb: Port }
  const valid: Valid[] = []

  // ---------- Portas e cabos ----------
  for (const c of doc.cables) {
    const da = devices.get(c.a.deviceId)
    const db = devices.get(c.b.deviceId)
    if (!da || !db) {
      add('error', 'Cabo ligado a dispositivo removido', 'cable', c.id)
      continue
    }
    connected.add(da.id).add(db.id)
    cableLength.set(c.id, c.lengthOverride ?? estimateCableLength(da, db, elev))

    let ok = true
    for (const [d, end] of [[da, c.a], [db, c.b]] as const) {
      const key = portKey(d.id, end.port)
      if (!models.has(d.modelId)) ok = false
      else if (end.port > ports.get(d.id)!.length) {
        add('error', `${d.name}: porta ${end.port} não existe (o modelo tem ${ports.get(d.id)!.length})`, 'cable', c.id)
        ok = false
      }
      if (portCable.has(key)) {
        add('error', `${d.name}: porta ${end.port} ligada duas vezes`, 'cable', c.id)
        ok = false
      } else portCable.set(key, c.id)
    }
    if (!ok) continue
    valid.push({ cable: c, da, db, pa: ports.get(da.id)![c.a.port - 1], pb: ports.get(db.id)![c.b.port - 1] })
  }

  for (const { cable: c, da, db, pa, pb } of valid) {
    const len = cableLength.get(c.id)!

    // Velocidade: o lado mais rápido fica limitado pelo mais lento
    const speed = Math.min(pa.speed, pb.speed)
    if (pa.speed !== pb.speed) {
      const [fast, fp, slow, sp] = pa.speed > pb.speed ? [da, pa, db, pb] : [db, pb, da, pa]
      add('warning', `${fast.name} (${fmt(fp.speed)}) ligado em porta de ${fmt(sp.speed)} de ${slow.name}`, 'cable', c.id)
    }

    // Cobre
    if (pa.media === 'rj45' || pb.media === 'rj45') {
      if (len > COPPER_MAX) add('error', `Cabo de cobre com ${len.toFixed(1)} m (máx. ${COPPER_MAX} m)`, 'cable', c.id)
      else if (len > COPPER_WARN) add('warning', `Cabo de cobre com ${len.toFixed(1)} m (perto do limite de ${COPPER_MAX} m)`, 'cable', c.id)
    }

    // PoE: o dispositivo alimentado (AP/câmera) puxa da porta do outro lado
    for (const [pd, pse, psePort] of [[da, db, pb], [db, da, pa]] as const) {
      const m = models.get(pd.modelId)!
      if ((m.type !== 'ap' && m.type !== 'camera') || m.poeClass === 'none') continue
      if (psePort.poe === 'none') {
        add('error', `${pd.name} precisa de PoE ${m.poeClass}, mas a porta ${psePort.n} de ${pse.name} não tem PoE`, 'cable', c.id)
        continue
      }
      if (POE_RANK[psePort.poe] < POE_RANK[m.poeClass])
        add('error', `${pd.name} precisa de PoE ${m.poeClass}, porta ${psePort.n} de ${pse.name} é ${psePort.poe}`, 'cable', c.id)
      poeUsed.set(pse.id, (poeUsed.get(pse.id) ?? 0) + m.poeDraw)
    }

    for (const [x, y] of [[da, db], [db, da]]) {
      if (!adj.has(x.id)) adj.set(x.id, [])
      adj.get(x.id)!.push({ peer: y.id, cable: c, speed })
    }
  }

  // Orçamento PoE
  for (const [id, used] of poeUsed) {
    const d = devices.get(id)!
    const m = models.get(d.modelId)!
    const budget = 'poeBudget' in m ? m.poeBudget : 0
    if (used > budget) add('error', `${d.name}: PoE ${used.toFixed(1)} W acima do orçamento de ${budget} W`, 'device', id)
  }

  for (const d of doc.devices)
    if (!connected.has(d.id)) add('warning', `${d.name} sem conexão`, 'device', d.id)

  // ---------- Topologia ----------
  // Loops: union-find; o cabo que une dois nós já ligados fecha um ciclo
  const parent = new Map<string, string>()
  const find = (x: string): string => {
    while (parent.get(x) && parent.get(x) !== x) x = parent.get(x)!
    return x
  }
  for (const { cable: c } of valid) {
    const ra = find(c.a.deviceId)
    const rb = find(c.b.deviceId)
    if (ra === rb) add('warning', 'Loop na topologia: confira STP/LAG', 'cable', c.id)
    else parent.set(ra, rb)
  }

  const typeOf = (d: Device) => models.get(d.modelId)?.type
  let roots = doc.devices.filter((d) => typeOf(d) === 'router')
  if (!roots.length) roots = doc.devices.filter((d) => typeOf(d) === 'firewall')

  // BFS a partir dos roteadores; o cabo pelo qual um nó foi alcançado é o uplink dele
  const hops = new Map<string, number>(roots.map((r) => [r.id, 0]))
  const upCable = new Map<string, { cable: string; speed: number }>()
  const queue = roots.map((r) => r.id)
  for (let i = 0; i < queue.length; i++) {
    const cur = queue[i]
    for (const e of adj.get(cur) ?? []) {
      if (hops.has(e.peer)) continue
      hops.set(e.peer, hops.get(cur)! + 1)
      upCable.set(e.peer, { cable: e.cable.id, speed: e.speed })
      queue.push(e.peer)
    }
  }

  if (!roots.length && doc.devices.length)
    add('info', 'Nenhum roteador/firewall no prédio: saltos e uplinks não são calculados', 'device', doc.devices[0].id)
  else
    for (const d of doc.devices) {
      const h = hops.get(d.id)
      if (h === undefined) {
        if (connected.has(d.id)) add('warning', `${d.name} sem caminho até o roteador`, 'device', d.id)
      } else if (h > MAX_HOPS) add('warning', `${d.name} está a ${h} saltos do roteador (STP recomenda até ${MAX_HOPS})`, 'device', d.id)
    }

  // Excesso no uplink: soma dos downlinks / uplink
  const uplink = new Map<string, { up: number; down: number; ratio: number }>()
  for (const d of doc.devices) {
    const up = upCable.get(d.id)
    if (typeOf(d) !== 'switch' || !up) continue
    const down = (adj.get(d.id) ?? []).filter((e) => e.cable.id !== up.cable).reduce((s, e) => s + e.speed, 0)
    const ratio = down / up.speed
    uplink.set(d.id, { up: up.speed, down, ratio })
    if (ratio > OVERSUB_WARN)
      add('warning', `${d.name}: downlinks somam ${fmt(down)} para uplink de ${fmt(up.speed)} (${ratio.toFixed(1)}:1)`, 'device', d.id)
  }

  const rank = { error: 2, warning: 1, info: 0 }
  const cableSeverity = new Map<string, Severity>()
  for (const a of alerts) {
    if (a.target.kind !== 'cable') continue
    const cur = cableSeverity.get(a.target.id)
    if (!cur || rank[a.severity] > rank[cur]) cableSeverity.set(a.target.id, a.severity)
  }
  alerts.sort((a, b) => rank[b.severity] - rank[a.severity])

  return { alerts, hops, uplink, poeUsed, cableLength, portCable, cableSeverity }
}
