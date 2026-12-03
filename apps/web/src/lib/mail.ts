// Envio de emails via SMTP (usado pelo fluxo de "esqueci minha senha" em src/auth/index.ts)
import nodemailer from 'nodemailer'

import { envServer as env } from './env-server'

const transporter = nodemailer.createTransport({
  host: env.SMTP_HOST,
  port: env.SMTP_PORT,
  auth: {
    user: env.SMTP_USER,
    pass: env.SMTP_PASS,
  },
})

type SendEmailOptions = {
  to: string
  subject: string
  html: string
  text?: string
}

const sendEmail = async (options: SendEmailOptions) => {
  if (!env.SMTP_HOST) {
    console.log(`[mail sem SMTP] para ${options.to}: ${options.subject}\n${options.text}`)
    return { success: true }
  }
  try {
    const info = await transporter.sendMail({
      from: `"${env.SMTP_FROM_NAME}" <${env.SMTP_FROM_EMAIL}>`,
      to: options.to,
      subject: options.subject,
      html: options.html,
      text: options.text,
    })

    console.log('Email enviado:', info.messageId)
    return { success: true, messageId: info.messageId }
  } catch (error) {
    console.error('Erro ao enviar email:', error)
    return { success: false, error }
  }
}

export { sendEmail }
