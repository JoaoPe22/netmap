// Modelo de domínio do NetMap compartilhado entre API e web (importado pelo web
// como `@netmap/api/netmap`). Só depende do zod — não usar aliases `@/` aqui,
// o web resolve `@/` para o próprio src.
import { z } from 'zod'

export const DEVICE_TYPES = ['switch', 'router', 'firewall', 'ap', 'camera'] as const
export const DEVICE_TYPE_LABEL: Record<DeviceType, string> = {
  switch: 'Switch',
  router: 'Roteador',
  firewall: 'Firewall',
  ap: 'Access Point',
  camera: 'Câmera',
}
export const POE = ['none', 'af', 'at', 'bt'] as const
export const POE_RANK: Record<Poe, number> = { none: 0, af: 1, at: 2, bt: 3 }
// Potência máxima entregue por porta (W) em cada padrão
export const POE_PORT_W: Record<Poe, number> = { none: 0, af: 15.4, at: 30, bt: 90 }
export const MEDIA = ['rj45', 'sfp'] as const
export const BANDS = ['2.4', '5', '6'] as const
export const WIFI_STANDARDS = ['n', 'ac', 'ax', 'be'] as const

const num = z.number().nonnegative()

// Portas guardadas em grupos (ex.: 24× 1G RJ45 PoE+ e 4× 10G SFP). A
// numeração é sequencial: o 1º grupo é 1..n, o 2º continua de n+1.
export const portGroupSchema = z.object({
  count: z.number().int().min(1).max(128),
  speed: z.number().int().positive(), // Mbps
  media: z.enum(MEDIA),
  poe: z.enum(POE), // o que a porta fornece
})

const poweredSchema = {
  poeClass: z.enum(POE), // o que o dispositivo exige ('none' = fonte própria)
  poeDraw: num, // consumo em W
}

export const radioSchema = z.object({
  band: z.enum(BANDS),
  standard: z.enum(WIFI_STANDARDS),
  txPower: z.number(), // dBm
  antennaGain: z.number(), // dBi
  streams: z.number().int().min(1).max(16),
})

const base = {
  vendor: z.string().trim().min(1).max(60),
  model: z.string().trim().min(1).max(80),
  ports: z.array(portGroupSchema).min(1),
}

export const modelSpecSchema = z.discriminatedUnion('type', [
  z.object({ type: z.enum(['switch', 'router', 'firewall']), ...base, poeBudget: num }),
  z.object({ type: z.literal('ap'), ...base, ...poweredSchema, radios: z.array(radioSchema).min(1) }),
  z.object({
    type: z.literal('camera'),
    ...base,
    ...poweredSchema,
    fovH: z.number().min(1).max(360), // graus
    range: num, // m
    resolution: z.string().trim().min(1).max(30), // ex.: 4MP, 2688x1520
  }),
])

export type DeviceType = (typeof DEVICE_TYPES)[number]
export type Poe = (typeof POE)[number]
export type PortGroup = z.infer<typeof portGroupSchema>
export type ModelSpec = z.infer<typeof modelSpecSchema>
export type DeviceModel = ModelSpec & { id: string }

export type Port = Omit<PortGroup, 'count'> & { n: number }
export const expandPorts = (groups: PortGroup[]): Port[] => {
  const out: Port[] = []
  for (const { count, ...p } of groups) for (let i = 0; i < count; i++) out.push({ ...p, n: out.length + 1 })
  return out
}

// ---------- Prédio (documento único em jsonb, salvo inteiro pelo autosave) ----------

export const WALL_MATERIALS = {
  drywall: { label: 'Drywall', thickness: 0.1 },
  alvenaria: { label: 'Alvenaria (tijolo)', thickness: 0.15 },
  concreto: { label: 'Concreto', thickness: 0.2 },
  vidro: { label: 'Vidro', thickness: 0.01 },
  madeira: { label: 'Madeira', thickness: 0.04 },
  metal: { label: 'Metal', thickness: 0.005 },
} as const
export type WallMaterial = keyof typeof WALL_MATERIALS

const point = z.object({ x: z.number(), y: z.number() }) // metros
const id = z.string().min(1).max(64)

export const wallSchema = z.object({
  id,
  a: point,
  b: point,
  thickness: z.number().positive().max(5),
  material: z.enum(Object.keys(WALL_MATERIALS) as [WallMaterial, ...WallMaterial[]]),
})

export const floorSchema = z.object({
  id,
  name: z.string().trim().min(1).max(60),
  height: z.number().positive().max(50), // pé-direito, m
  background: z
    .object({
      src: z.string().max(200), // /api/v1/images/:id
      metersPerPixel: z.number().positive(),
      width: z.number().positive(), // px da imagem original
      height: z.number().positive(),
      opacity: z.number().min(0).max(1),
    })
    .nullable(),
  walls: z.array(wallSchema),
})

export const deviceSchema = z.object({
  id,
  modelId: z.string(),
  name: z.string().trim().min(1).max(60),
  floorId: id,
  x: z.number(),
  y: z.number(),
})

const cableEnd = z.object({ deviceId: id, port: z.number().int().min(1) })
export const cableSchema = z.object({
  id,
  a: cableEnd,
  b: cableEnd,
  lengthOverride: z.number().positive().nullable(), // m, null = estimado
})

export const buildingDocSchema = z.object({
  floors: z.array(floorSchema).min(1),
  devices: z.array(deviceSchema),
  cables: z.array(cableSchema),
})

export type Wall = z.infer<typeof wallSchema>
export type Floor = z.infer<typeof floorSchema>
export type Device = z.infer<typeof deviceSchema>
export type Cable = z.infer<typeof cableSchema>
export type BuildingDoc = z.infer<typeof buildingDocSchema>

export const emptyDoc = (): BuildingDoc => ({
  floors: [{ id: crypto.randomUUID(), name: 'Térreo', height: 3, background: null, walls: [] }],
  devices: [],
  cables: [],
})

// Formato de import/export de prédio: imagens de fundo vão embutidas como data URL
export const buildingExportSchema = z.object({
  netmap: z.literal(1),
  name: z.string().trim().min(1).max(120),
  doc: buildingDocSchema,
  images: z.record(z.string(), z.string().startsWith('data:image/')),
  // Modelos usados, para o import funcionar em outra instalação
  models: z.array(z.intersection(modelSpecSchema, z.object({ id: z.uuid() }))),
})
export type BuildingExport = z.infer<typeof buildingExportSchema>
