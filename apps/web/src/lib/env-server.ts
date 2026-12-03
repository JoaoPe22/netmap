import { z } from 'zod'

const envServerSchema = z.object({
  BETTER_AUTH_SECRET: z.string().nonempty(),
  BETTER_AUTH_URL: z.url(),
  DATABASE_URL: z.url(),
  // SMTP é opcional (só usado em "esqueci a senha"): sem ele, o link de
  // redefinição sai no log do servidor.
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM_NAME: z.string().default('NetMap'),
  SMTP_FROM_EMAIL: z.string().optional(),
})

// `|| undefined`: linha vazia no .env (SMTP_HOST=) conta como ausente
const rawEnv = {
  BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET,
  BETTER_AUTH_URL: process.env.BETTER_AUTH_URL,
  DATABASE_URL: process.env.DATABASE_URL,
  SMTP_HOST: process.env.SMTP_HOST || undefined,
  SMTP_PORT: process.env.SMTP_PORT || undefined,
  SMTP_USER: process.env.SMTP_USER || undefined,
  SMTP_PASS: process.env.SMTP_PASS || undefined,
  SMTP_FROM_NAME: process.env.SMTP_FROM_NAME || undefined,
  SMTP_FROM_EMAIL: process.env.SMTP_FROM_EMAIL || undefined,
}

const envServer =
  process.env.NEXT_PHASE === 'phase-production-build'
    ? (rawEnv as unknown as z.infer<typeof envServerSchema>)
    : envServerSchema.parse(rawEnv)

export { envServer }
