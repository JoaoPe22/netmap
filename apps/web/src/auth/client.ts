// Instância do better-auth usada nos componentes client ('use client'):
// login, cadastro, leitura da sessão (useSession) e logout.
// Sem baseURL: usa a origem da página, então funciona por qualquer IP/nome da rede interna.
import { createAuthClient } from 'better-auth/react'

const authClient = createAuthClient()

export { authClient }
