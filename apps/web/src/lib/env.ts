import { z } from 'zod'

const envSchema = z.object({
  NEXT_PUBLIC_APPLICATION_TIMEZONE: z.string().default('America/Cuiaba'),
})

const rawEnv = {
  NEXT_PUBLIC_APPLICATION_TIMEZONE:
    process.env.NEXT_PUBLIC_APPLICATION_TIMEZONE,
}

const env =
  process.env.NEXT_PHASE === 'phase-production-build'
    ? (rawEnv as unknown as z.infer<typeof envSchema>)
    : envSchema.parse(rawEnv)

export { env }
