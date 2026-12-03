'use client'

import type { BuildingExport } from '@netmap/api/netmap'
import { buildingExportSchema } from '@netmap/api/netmap'
import { Copy, Download, Plus, Trash2, Upload } from 'lucide-react'
import Link from 'next/link'
import { useRef, useState } from 'react'
import { toast } from 'sonner'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  api,
  type BuildingSummary,
  downloadJson,
  readFile,
  toastError,
  useApiMutation,
  useBuildings,
} from '@/lib/api'

const PageContent = () => {
  const { data, isLoading } = useBuildings()
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [toDelete, setToDelete] = useState<BuildingSummary | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const create = useApiMutation('buildings', (name: string) =>
    api.post('buildings', { json: { name } }).json(),
  )
  const duplicate = useApiMutation('buildings', (id: string) =>
    api.post(`buildings/${id}/duplicate`).json(),
  )
  const remove = useApiMutation('buildings', (id: string) =>
    api.delete(`buildings/${id}`),
  )
  const importBuilding = useApiMutation('buildings', (data: BuildingExport) =>
    api.post('buildings/import', { json: data }).json(),
  )

  const onExport = async (b: BuildingSummary) => {
    try {
      downloadJson(b.name, await api.get(`buildings/${b.id}/export`).json())
    } catch (e) {
      toastError(e)
    }
  }

  const onImport = async (file?: File) => {
    if (!file) return
    try {
      const parsed = buildingExportSchema.safeParse(
        JSON.parse(await readFile(file, 'text')),
      )
      if (!parsed.success) {
        toast.error('Arquivo não é um prédio exportado pelo NetMap.')
        return
      }
      await importBuilding.mutateAsync(parsed.data)
      toast.success(`"${parsed.data.name}" importado.`)
    } catch {
      toast.error('JSON inválido.')
    } finally {
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  return (
    <Card className="w-full">
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="text-2xl">Prédios</CardTitle>
        <div className="flex gap-2">
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => onImport(e.target.files?.[0])}
          />
          <Button
            variant="outline"
            onClick={() => fileRef.current?.click()}
            disabled={importBuilding.isPending}
          >
            <Upload /> Importar JSON
          </Button>
          <Button variant="secondary" onClick={() => setCreating(true)}>
            <Plus /> Novo prédio
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <Skeleton className="h-40" />
        ) : !data?.length ? (
          <p className="text-muted-foreground py-10 text-center">
            Nenhum prédio ainda. Crie um ou importe um JSON exportado.
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nome</TableHead>
                <TableHead className="text-right">Andares</TableHead>
                <TableHead className="text-right">Dispositivos</TableHead>
                <TableHead>Alterado em</TableHead>
                <TableHead className="w-0" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.map((b) => (
                <TableRow key={b.id}>
                  <TableCell>
                    <Link
                      href={`/predios/${b.id}`}
                      className="font-medium hover:underline"
                    >
                      {b.name}
                    </Link>
                  </TableCell>
                  <TableCell className="text-right">{b.floors}</TableCell>
                  <TableCell className="text-right">{b.devices}</TableCell>
                  <TableCell>
                    {new Date(b.updatedAt).toLocaleString('pt-BR')}
                  </TableCell>
                  <TableCell className="flex gap-1">
                    <Button
                      size="icon"
                      variant="ghost"
                      title="Duplicar"
                      onClick={() => duplicate.mutate(b.id)}
                    >
                      <Copy />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      title="Exportar JSON"
                      onClick={() => onExport(b)}
                    >
                      <Download />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      title="Excluir"
                      onClick={() => setToDelete(b)}
                    >
                      <Trash2 />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent>
          <form
            className="flex flex-col gap-4"
            onSubmit={async (e) => {
              e.preventDefault()
              await create.mutateAsync(name)
              setName('')
              setCreating(false)
            }}
          >
            <DialogHeader>
              <DialogTitle>Novo prédio</DialogTitle>
            </DialogHeader>
            <Input
              autoFocus
              required
              maxLength={120}
              placeholder="Nome do prédio"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <DialogFooter>
              <Button type="submit" variant="secondary" disabled={create.isPending}>
                Criar
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir &quot;{toDelete?.name}&quot;?</AlertDialogTitle>
            <AlertDialogDescription>
              Andares, paredes, dispositivos e cabos do prédio serão apagados.
              Exporte o JSON antes se quiser guardar uma cópia.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => toDelete && remove.mutate(toDelete.id)}
            >
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  )
}

export { PageContent }
