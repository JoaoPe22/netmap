// Catálogo inicial (~55 modelos). Só roda com a tabela vazia: `pnpm db:seed`.
// Valores tirados de datasheets de memória/aproximados (potência de rádio,
// ganho, alcance de IR): conferir no datasheet antes de usar em projeto real.
import { count } from 'drizzle-orm'

import type { ModelSpec, Poe, PortGroup } from '../netmap'
import { modelSpecSchema } from '../netmap'
import { db } from '.'
import { deviceModel } from './schema'

type NetType = 'switch' | 'router' | 'firewall'
const G = 1000
const g = (count: number, speed: number, media: 'rj45' | 'sfp' = 'rj45', poe: Poe = 'none'): PortGroup => ({
  count,
  speed,
  media,
  poe,
})
const net = (type: NetType, vendor: string, model: string, ports: PortGroup[], poeBudget = 0): ModelSpec => ({
  type,
  vendor,
  model,
  ports,
  poeBudget,
})
type Radio = [band: '2.4' | '5' | '6', standard: 'n' | 'ac' | 'ax' | 'be', txPower: number, gain: number, streams: number]
const ap = (vendor: string, model: string, uplink: number, poeClass: Poe, poeDraw: number, radios: Radio[]): ModelSpec => ({
  type: 'ap',
  vendor,
  model,
  ports: [g(1, uplink)],
  poeClass,
  poeDraw,
  radios: radios.map(([band, standard, txPower, antennaGain, streams]) => ({ band, standard, txPower, antennaGain, streams })),
})
const cam = (vendor: string, model: string, poeClass: Poe, poeDraw: number, fovH: number, range: number, resolution: string): ModelSpec => ({
  type: 'camera',
  vendor,
  model,
  ports: [g(1, 100)],
  poeClass,
  poeDraw,
  fovH,
  range,
  resolution,
})

const UBNT = 'Ubiquiti'
const TPL = 'TP-Link Omada'
const MT = 'MikroTik'
const INT = 'Intelbras'
const CS = 'Cisco'
const AR = 'Aruba'
const HK = 'Hikvision'

const models: ModelSpec[] = [
  // Ubiquiti
  net('switch', UBNT, 'USW-Lite-8-PoE', [g(4, G, 'rj45', 'at'), g(4, G)], 52),
  net('switch', UBNT, 'USW-Lite-16-PoE', [g(8, G, 'rj45', 'at'), g(8, G)], 45),
  net('switch', UBNT, 'USW-24-PoE', [g(16, G, 'rj45', 'at'), g(8, G), g(2, G, 'sfp')], 95),
  net('switch', UBNT, 'USW-Pro-24-PoE', [g(16, G, 'rj45', 'at'), g(8, G, 'rj45', 'bt'), g(2, 10 * G, 'sfp')], 400),
  net('switch', UBNT, 'USW-Pro-48-PoE', [g(40, G, 'rj45', 'at'), g(8, G, 'rj45', 'bt'), g(4, 10 * G, 'sfp')], 600),
  net('switch', UBNT, 'USW-Enterprise-24-PoE', [g(12, 2500, 'rj45', 'bt'), g(12, G, 'rj45', 'at'), g(2, 10 * G, 'sfp')], 400),
  net('switch', UBNT, 'USW-Aggregation', [g(8, 10 * G, 'sfp')]),
  net('router', UBNT, 'UDM-Pro', [g(8, G), g(1, G), g(2, 10 * G, 'sfp')]),
  net('router', UBNT, 'UCG-Ultra', [g(4, G), g(1, 2500)]),
  ap(UBNT, 'U6-Lite', G, 'af', 12, [['2.4', 'ax', 20, 2.8, 2], ['5', 'ax', 23, 3, 2]]),
  ap(UBNT, 'U6-Pro', G, 'at', 13, [['2.4', 'ax', 22, 4, 2], ['5', 'ax', 26, 6, 4]]),
  ap(UBNT, 'U6-Enterprise', 2500, 'at', 22, [['2.4', 'ax', 22, 4, 2], ['5', 'ax', 26, 6, 4], ['6', 'ax', 25, 6, 4]]),
  ap(UBNT, 'U7-Pro', 2500, 'at', 21, [['2.4', 'be', 22, 4, 2], ['5', 'be', 26, 6, 2], ['6', 'be', 24, 5.4, 2]]),
  cam(UBNT, 'UVC-G4-Bullet', 'af', 4, 87, 25, '4MP'),
  cam(UBNT, 'UVC-G5-Dome', 'af', 4.5, 113, 9, '4MP'),

  // TP-Link Omada
  net('switch', TPL, 'SG2210P', [g(8, G, 'rj45', 'at'), g(2, G, 'sfp')], 61),
  net('switch', TPL, 'SG2428P', [g(24, G, 'rj45', 'at'), g(4, G, 'sfp')], 250),
  net('switch', TPL, 'SG3428MP', [g(24, G, 'rj45', 'at'), g(4, G, 'sfp')], 384),
  net('switch', TPL, 'SG3428X', [g(24, G), g(4, 10 * G, 'sfp')]),
  net('router', TPL, 'ER605', [g(5, G)]),
  net('router', TPL, 'ER7206', [g(1, G, 'sfp'), g(5, G)]),
  ap(TPL, 'EAP245', G, 'af', 12.6, [['2.4', 'n', 23, 4, 3], ['5', 'ac', 23, 5, 3]]),
  ap(TPL, 'EAP650', G, 'at', 13.2, [['2.4', 'ax', 23, 4, 2], ['5', 'ax', 23, 5, 2]]),
  ap(TPL, 'EAP670', 2500, 'at', 22.2, [['2.4', 'ax', 23, 4, 2], ['5', 'ax', 23, 5, 4]]),
  ap(TPL, 'EAP772', 2500, 'at', 23, [['2.4', 'be', 23, 4, 2], ['5', 'be', 23, 5, 2], ['6', 'be', 23, 5, 2]]),

  // MikroTik
  net('switch', MT, 'CRS326-24G-2S+RM', [g(24, G), g(2, 10 * G, 'sfp')]),
  net('switch', MT, 'CRS328-24P-4S+RM', [g(24, G, 'rj45', 'at'), g(4, 10 * G, 'sfp')], 450),
  net('switch', MT, 'CRS309-1G-8S+IN', [g(1, G), g(8, 10 * G, 'sfp')]),
  net('router', MT, 'hEX RB750Gr3', [g(5, G)]),
  net('router', MT, 'RB5009UPr+S+IN', [g(1, 2500, 'rj45', 'at'), g(7, G, 'rj45', 'at'), g(1, 10 * G, 'sfp')], 130),
  net('router', MT, 'CCR2004-16G-2S+', [g(16, G), g(2, 10 * G, 'sfp')]),
  ap(MT, 'cAP ax', G, 'at', 17, [['2.4', 'ax', 26, 3.5, 2], ['5', 'ax', 28, 5.5, 2]]),

  // Intelbras
  net('switch', INT, 'SG 2404 PoE L+', [g(24, G, 'rj45', 'at'), g(4, G, 'sfp')], 370),
  net('switch', INT, 'SG 2404 MR L2+', [g(24, G), g(4, G, 'sfp')]),
  net('switch', INT, 'SF 1008 PoE', [g(8, 100, 'rj45', 'at'), g(2, G)], 120),
  ap(INT, 'AP 1350 AC-S', G, 'af', 12, [['2.4', 'n', 23, 4, 2], ['5', 'ac', 23, 5, 2]]),
  ap(INT, 'AP 3000 AX', G, 'at', 18, [['2.4', 'ax', 23, 4, 2], ['5', 'ax', 24, 5, 2]]),
  cam(INT, 'VIP 1230 B', 'af', 4, 88, 30, '2MP'),
  cam(INT, 'VIP 3230 D', 'af', 4, 90, 30, '2MP'),
  cam(INT, 'VIP 5450 Z', 'at', 14, 100, 50, '4MP'),

  // Cisco
  net('switch', CS, 'Catalyst 9200L-24P-4G', [g(24, G, 'rj45', 'at'), g(4, G, 'sfp')], 370),
  net('switch', CS, 'Catalyst 9300-48P', [g(48, G, 'rj45', 'at'), g(4, 10 * G, 'sfp')], 437),
  net('switch', CS, 'CBS350-24FP-4G', [g(24, G, 'rj45', 'at'), g(4, G, 'sfp')], 370),
  net('switch', CS, 'Catalyst 1000-8P-2G-L', [g(8, G, 'rj45', 'at'), g(2, G, 'sfp')], 67),
  net('router', CS, 'ISR 1111-8P', [g(2, G), g(8, G)]),
  net('firewall', CS, 'Firepower 1010', [g(6, G), g(2, G, 'rj45', 'at')], 60),
  ap(CS, 'Catalyst 9120AXI', 2500, 'at', 25.5, [['2.4', 'ax', 23, 4, 4], ['5', 'ax', 26, 5, 4]]),
  ap(CS, 'Catalyst 9136I', 5000, 'bt', 33, [['2.4', 'ax', 23, 4, 4], ['5', 'ax', 26, 6, 8], ['6', 'ax', 24, 6, 4]]),

  // Aruba
  net('switch', AR, 'Instant On 1930 24G PoE 4SFP+', [g(24, G, 'rj45', 'at'), g(4, 10 * G, 'sfp')], 370),
  net('switch', AR, 'CX 6100 24G PoE 4SFP+', [g(24, G, 'rj45', 'at'), g(4, 10 * G, 'sfp')], 370),
  net('switch', AR, 'CX 6200F 48G PoE 4SFP+', [g(48, G, 'rj45', 'at'), g(4, 10 * G, 'sfp')], 740),
  ap(AR, 'AP-505', G, 'af', 13.3, [['2.4', 'ax', 21, 3.5, 2], ['5', 'ax', 21, 5.8, 2]]),
  ap(AR, 'AP-535', 5000, 'bt', 30, [['2.4', 'ax', 21, 3.6, 4], ['5', 'ax', 21, 5.8, 4]]),
  ap(AR, 'Instant On AP22', G, 'af', 12.4, [['2.4', 'ax', 20, 4, 2], ['5', 'ax', 22, 5, 2]]),

  // Hikvision
  net('switch', HK, 'DS-3E0510P-E', [g(8, G, 'rj45', 'at'), g(1, G), g(1, G, 'sfp')], 110),
  cam(HK, 'DS-2CD2043G2-I', 'af', 6.5, 103, 40, '4MP'),
  cam(HK, 'DS-2CD2143G2-I', 'af', 5.5, 103, 30, '4MP'),
  cam(HK, 'DS-2CD2387G2-LU', 'af', 9, 109, 30, '8MP'),
  cam(HK, 'DS-2DE4425IW-DE', 'at', 25, 57, 100, '4MP'),
]

async function main() {
  const [{ total }] = await db.select({ total: count() }).from(deviceModel)
  if (total > 0) {
    console.log(`Catálogo já tem ${total} modelos, seed ignorado.`)
  } else {
    await db.insert(deviceModel).values(models.map((m) => ({ spec: modelSpecSchema.parse(m) })))
    console.log(`${models.length} modelos inseridos.`)
  }
}

main().then(() => process.exit(0))
