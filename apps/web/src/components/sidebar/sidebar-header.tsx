import { Network } from 'lucide-react'
import Link from 'next/link'

import { SidebarHeader } from '@/components/ui/sidebar'

const AppSidebarHeader = () => {
  return (
    <SidebarHeader>
      <Link href="/" className="flex items-center gap-2 p-1 text-lg font-semibold">
        <Network className="size-6 shrink-0" />
        <span className="group-data-[collapsible=icon]:hidden">NetMap</span>
      </Link>
    </SidebarHeader>
  )
}

export { AppSidebarHeader }
