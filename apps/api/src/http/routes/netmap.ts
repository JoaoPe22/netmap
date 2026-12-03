// Rotas do NetMap: catálogo de modelos, prédios (documento + autosave) e
// imagens de planta. Todas exigem sessão. O web chega aqui via rewrite
// /api/v1/* (mesma origem, o cookie da sessão vai junto).
import { and, eq, inArray, sql } from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'
import type { ZodTypeProvider } from 'fastify-type-provider-zod'
import { z } from 'zod'

import { db } from '@/database'
import { building, deviceModel, image } from '@/database/schema'
import { authenticate } from '@/http/middlewares/auth'
import {
  buildingDocSchema,
  buildingExportSchema,
  emptyDoc,
  modelSpecSchema,
} from '@/netmap'

const idParams = z.object({ id: z.uuid() })
const IMAGE_PREFIX = '/api/v1/images/'
const notFound = { message: 'Não encontrado.' }

export async function netmapRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>()
  app.addHook('preHandler', authenticate)

  // ---------- Catálogo ----------
  app.get('/models', async () => {
    const rows = await db.select().from(deviceModel)
    return rows.map((r) => ({ ...r.spec, id: r.id }))
  })

  app.post('/models', { schema: { body: modelSpecSchema } }, async (req) => {
    const [row] = await db.insert(deviceModel).values({ spec: req.body }).returning()
    return { ...row.spec, id: row.id }
  })

  app.post('/models/import', { schema: { body: z.array(modelSpecSchema).min(1).max(5000) } }, async (req) => {
    await db.insert(deviceModel).values(req.body.map((spec) => ({ spec })))
    return { imported: req.body.length }
  })

  app.put('/models/:id', { schema: { params: idParams, body: modelSpecSchema } }, async (req, reply) => {
    const [row] = await db
      .update(deviceModel)
      .set({ spec: req.body })
      .where(eq(deviceModel.id, req.params.id))
      .returning()
    if (!row) return reply.status(404).send(notFound)
    return { ...row.spec, id: row.id }
  })

  app.delete('/models/:id', { schema: { params: idParams } }, async (req, reply) => {
    await db.delete(deviceModel).where(eq(deviceModel.id, req.params.id))
    return reply.status(204).send()
  })

  // ---------- Prédios ----------
  app.get('/buildings', async () => {
    return db
      .select({
        id: building.id,
        name: building.name,
        updatedAt: building.updatedAt,
        floors: sql<number>`jsonb_array_length(${building.doc}->'floors')`,
        devices: sql<number>`jsonb_array_length(${building.doc}->'devices')`,
      })
      .from(building)
      .orderBy(building.name)
  })

  app.post('/buildings', { schema: { body: z.object({ name: z.string().trim().min(1).max(120) }) } }, async (req) => {
    const [row] = await db.insert(building).values({ name: req.body.name, doc: emptyDoc() }).returning()
    return row
  })

  app.get('/buildings/:id', { schema: { params: idParams } }, async (req, reply) => {
    const row = await db.query.building.findFirst({ where: eq(building.id, req.params.id) })
    return row ?? reply.status(404).send(notFound)
  })

  app.put(
    '/buildings/:id',
    {
      schema: {
        params: idParams,
        body: z.object({
          name: z.string().trim().min(1).max(120).optional(),
          doc: buildingDocSchema,
          version: z.number().int(),
        }),
      },
    },
    async (req, reply) => {
      const { name, doc, version } = req.body
      const [row] = await db
        .update(building)
        .set({ doc, version: version + 1, ...(name && { name }) })
        .where(and(eq(building.id, req.params.id), eq(building.version, version)))
        .returning({ version: building.version, updatedAt: building.updatedAt })
      if (row) return row
      const exists = await db.query.building.findFirst({ where: eq(building.id, req.params.id), columns: { id: true } })
      return exists
        ? reply.status(409).send({ message: 'O prédio foi alterado por outra pessoa. Recarregue a página.' })
        : reply.status(404).send(notFound)
    },
  )

  app.post('/buildings/:id/duplicate', { schema: { params: idParams } }, async (req, reply) => {
    const src = await db.query.building.findFirst({ where: eq(building.id, req.params.id) })
    if (!src) return reply.status(404).send(notFound)
    // Imagens são imutáveis: a cópia aponta para as mesmas
    const [row] = await db.insert(building).values({ name: `${src.name} (cópia)`, doc: src.doc }).returning()
    return row
  })

  // ponytail: imagens do prédio ficam órfãs na tabela image; limpar com um GC se o volume importar
  app.delete('/buildings/:id', { schema: { params: idParams } }, async (req, reply) => {
    await db.delete(building).where(eq(building.id, req.params.id))
    return reply.status(204).send()
  })

  app.get('/buildings/:id/export', { schema: { params: idParams } }, async (req, reply) => {
    const row = await db.query.building.findFirst({ where: eq(building.id, req.params.id) })
    if (!row) return reply.status(404).send(notFound)
    const imageIds = row.doc.floors.flatMap((f) => (f.background ? [f.background.src.slice(IMAGE_PREFIX.length)] : []))
    const modelIds = [...new Set(row.doc.devices.map((d) => d.modelId))]
    const [imgs, models] = await Promise.all([
      imageIds.length ? db.select().from(image).where(inArray(image.id, imageIds)) : [],
      modelIds.length ? db.select().from(deviceModel).where(inArray(deviceModel.id, modelIds)) : [],
    ])
    return {
      netmap: 1,
      name: row.name,
      doc: row.doc,
      images: Object.fromEntries(imgs.map((i) => [IMAGE_PREFIX + i.id, i.dataUrl])),
      models: models.map((m) => ({ ...m.spec, id: m.id })),
    }
  })

  app.post('/buildings/import', { bodyLimit: 60 * 1024 * 1024, schema: { body: buildingExportSchema } }, async (req) => {
    const { name, doc, images, models } = req.body
    return db.transaction(async (tx) => {
      if (models.length) {
        await tx
          .insert(deviceModel)
          .values(models.map(({ id, ...spec }) => ({ id, spec })))
          .onConflictDoNothing()
      }
      for (const floor of doc.floors) {
        const dataUrl = floor.background && images[floor.background.src]
        if (!floor.background) continue
        if (!dataUrl) {
          floor.background = null
          continue
        }
        const [img] = await tx.insert(image).values({ dataUrl }).returning({ id: image.id })
        floor.background.src = IMAGE_PREFIX + img.id
      }
      const [row] = await tx.insert(building).values({ name, doc }).returning()
      return row
    })
  })

  // ---------- Imagens de planta ----------
  app.post(
    '/images',
    {
      bodyLimit: 30 * 1024 * 1024,
      schema: { body: z.object({ dataUrl: z.string().regex(/^data:image\/(png|jpeg|webp);base64,/) }) },
    },
    async (req) => {
      const [row] = await db.insert(image).values({ dataUrl: req.body.dataUrl }).returning({ id: image.id })
      return { src: IMAGE_PREFIX + row.id }
    },
  )

  app.get('/images/:id', { schema: { params: idParams } }, async (req, reply) => {
    const row = await db.query.image.findFirst({ where: eq(image.id, req.params.id) })
    if (!row) return reply.status(404).send(notFound)
    const [head, b64] = row.dataUrl.split(',')
    return reply
      .header('Content-Type', head.slice(5, head.indexOf(';')))
      .header('Cache-Control', 'private, max-age=31536000, immutable')
      .send(Buffer.from(b64, 'base64'))
  })
}
