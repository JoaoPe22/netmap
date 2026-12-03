'use client'

import { useQuery } from '@tanstack/react-query'
import { use } from 'react'

import { Skeleton } from '@/components/ui/skeleton'
import { api, type Building, useModels } from '@/lib/api'

import { Editor } from './_components/editor'

const EditorPage = ({ params }: { params: Promise<{ id: string }> }) => {
  const { id } = use(params)
  // staleTime infinito: depois de aberto, o editor é a fonte da verdade (autosave)
  const building = useQuery({
    queryKey: ['building', id],
    queryFn: () => api.get(`buildings/${id}`).json<Building>(),
    staleTime: Infinity,
    gcTime: 0,
  })
  const models = useModels()

  if (building.isError) return <p className="p-6">Prédio não encontrado.</p>
  if (!building.data || !models.data) return <Skeleton className="m-2 h-[80svh]" />
  return <Editor building={building.data} models={models.data} />
}

export default EditorPage
