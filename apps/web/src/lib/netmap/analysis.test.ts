// node --test src/lib/netmap/analysis.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { BuildingDoc, DeviceModel } from '@netmap/api/netmap'

import { analyze } from './analysis.ts'

const models = new Map<string, DeviceModel>(
  (
    [
      { id: 'rt', type: 'router', vendor: 'X', model: 'R', ports: [{ count: 4, speed: 1000, media: 'rj45', poe: 'none' }], poeBudget: 0 },
      {
        id: 'sw',
        type: 'switch',
        vendor: 'X',
        model: 'S',
        ports: [
          { count: 4, speed: 1000, media: 'rj45', poe: 'af' },
          { count: 4, speed: 1000, media: 'rj45', poe: 'at' },
        ],
        poeBudget: 15,
      },
      { id: 'ap', type: 'ap', vendor: 'X', model: 'A', ports: [{ count: 1, speed: 2500, media: 'rj45', poe: 'none' }], poeClass: 'at', poeDraw: 13, radios: [{ band: '5', standard: 'ax', txPower: 20, antennaGain: 4, streams: 2 }] },
      { id: 'cam', type: 'camera', vendor: 'X', model: 'C', ports: [{ count: 1, speed: 100, media: 'rj45', poe: 'none' }], poeClass: 'af', poeDraw: 4, fovH: 90, range: 30, resolution: '4MP' },
    ] satisfies DeviceModel[]
  ).map((m) => [m.id, m]),
)

const dev = (id: string, modelId: string, x = 0, y = 0, floorId = 'f1') => ({ id, modelId, name: id.toUpperCase(), floorId, x, y })
const cab = (id: string, a: string, pa: number, b: string, pb: number, lengthOverride: number | null = null) => ({
  id,
  a: { deviceId: a, port: pa },
  b: { deviceId: b, port: pb },
  lengthOverride,
})

const doc: BuildingDoc = {
  floors: [
    { id: 'f1', name: 'T', height: 3, background: null, walls: [] },
    { id: 'f2', name: '1', height: 3, background: null, walls: [] },
  ],
  devices: [dev('r', 'rt'), dev('s', 'sw', 10, 0), dev('a', 'ap', 10, 5, 'f2'), dev('c', 'cam'), dev('c2', 'cam'), dev('lone', 'cam')],
  cables: [
    cab('up', 'r', 1, 's', 8),
    cab('ap', 's', 1, 'a', 1), // AP 2.5G/at numa porta 1G/af
    cab('cam', 's', 5, 'c', 1, 95), // 95 m: aviso
    cab('dup', 's', 5, 'c2', 1, 120), // porta 5 duas vezes
    cab('loop', 'r', 2, 's', 7),
    cab('ghost', 'r', 9, 'c2', 1),
  ],
}

test('analyze aponta cada gargalo', () => {
  const r = analyze(doc, models)
  const msgs = r.alerts.map((a) => `${a.severity}|${a.target.id}|${a.message}`)
  const has = (re: RegExp) => assert.ok(msgs.some((m) => re.test(m)), `faltou ${re}\n${msgs.join('\n')}`)

  has(/^warning\|ap\|A \(2.5G\) ligado em porta de 1G de S/)
  has(/^error\|ap\|A precisa de PoE at, porta 1 de S é af/)
  has(/^error\|s\|S: PoE 17\.0 W acima do orçamento de 15 W/)
  has(/^warning\|cam\|Cabo de cobre com 95\.0 m/)
  has(/^error\|dup\|S: porta 5 ligada duas vezes/)
  has(/^error\|ghost\|R: porta 9 não existe/)
  has(/^warning\|loop\|Loop na topologia/)
  has(/^warning\|lone\|LONE sem conexão/)

  // estimativa: (|dx| 0 + |dy| 5 + 3 m de andar) * 1,1
  assert.equal(r.cableLength.get('ap')!.toFixed(2), '8.80')
  assert.equal(r.hops.get('s'), 1)
  assert.equal(r.hops.get('a'), 2)
  // uplink de S (1G pela porta 8, ou 7 — quem a BFS achar primeiro) contra os downlinks
  assert.deepEqual(r.uplink.get('s'), { up: 1000, down: 2100, ratio: 2.1 })
  assert.equal(r.cableSeverity.get('ap'), 'error')
})
