// Cliente da API (Fastify atrás do rewrite /api/v1, ver next.config.ts) e os
// hooks de React Query das telas de Prédios e Catálogo.
import type { BuildingDoc, DeviceModel, ModelSpec } from '@netmap/api/netmap'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import ky from 'ky'
import { toast } from 'sonner'

import { extractErrorMessage } from '@/lib/error-handler'

export const api = ky.create({ prefixUrl: '/api/v1', credentials: 'include', timeout: 60_000 })

export type BuildingSummary = { id: string; name: string; updatedAt: string; floors: number; devices: number }
export type Building = { id: string; name: string; doc: BuildingDoc; version: number; updatedAt: string }

export const toastError = async (error: unknown) => toast.error(await extractErrorMessage(error))

export const useModels = () =>
  useQuery({ queryKey: ['models'], queryFn: () => api.get('models').json<DeviceModel[]>() })

export const useBuildings = () =>
  useQuery({ queryKey: ['buildings'], queryFn: () => api.get('buildings').json<BuildingSummary[]>() })

// Mutação genérica que invalida a lista ao terminar e mostra erro em toast
export const useApiMutation = <T, R>(key: 'models' | 'buildings', fn: (vars: T) => Promise<R>) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: () => qc.invalidateQueries({ queryKey: [key] }),
    onError: toastError,
  })
}

export const saveModel = ({ id, ...spec }: ModelSpec & { id?: string }) =>
  id ? api.put(`models/${id}`, { json: spec }).json() : api.post('models', { json: spec }).json()

export const readFile = (file: File, as: 'text' | 'dataUrl') =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(r.result as string)
    r.onerror = () => reject(r.error)
    if (as === 'text') r.readAsText(file)
    else r.readAsDataURL(file)
  })

export const downloadJson = (name: string, data: unknown) => {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
  a.download = `${name}.json`
  a.click()
  URL.revokeObjectURL(a.href)
}
