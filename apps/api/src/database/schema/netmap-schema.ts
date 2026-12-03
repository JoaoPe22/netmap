import { integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'

import type { BuildingDoc, ModelSpec } from '../../netmap'

// Catálogo: o modelo inteiro (tipo, fabricante, portas, rádios...) fica no jsonb
export const deviceModel = pgTable('device_model', {
  id: uuid().primaryKey().defaultRandom(),
  spec: jsonb().$type<ModelSpec>().notNull(),
  createdAt: timestamp().defaultNow().notNull(),
})

// Prédio = um documento (andares, paredes, dispositivos, cabos). `version`
// faz o controle otimista: quem salvar sobre versão velha recebe 409.
export const building = pgTable('building', {
  id: uuid().primaryKey().defaultRandom(),
  name: text().notNull(),
  doc: jsonb().$type<BuildingDoc>().notNull(),
  version: integer().default(1).notNull(),
  createdAt: timestamp().defaultNow().notNull(),
  updatedAt: timestamp()
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
})

// Plantas de fundo, como data URL (fora do doc para o autosave não reenviar MBs)
export const image = pgTable('image', {
  id: uuid().primaryKey().defaultRandom(),
  dataUrl: text().notNull(),
  createdAt: timestamp().defaultNow().notNull(),
})
