import { cn } from '@/lib/utils'
import { IconChevronDown } from '@tabler/icons-react'
import React, { useEffect, useState } from 'react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Button } from '@/components/ui/button'
import { useShallow } from 'zustand/react/shallow'
import { useHyperliquidStore } from '@/store/HyperliquidStore'
import { isIsolatedOnly } from '@/utils/hip3'

interface MarginModeProps {
  isCross: boolean
  setIsCross: React.Dispatch<React.SetStateAction<boolean>>
  isRTL: boolean
  selectedAsset?: string
}

const MarginMode = ({ setIsCross, isCross, isRTL, selectedAsset }: MarginModeProps) => {
  const { activeAssetData, perpsMeta } = useHyperliquidStore(
    useShallow((state) => ({
      activeAssetData: state.activeAssetData,
      perpsMeta: state.perpsMeta
    }))
  )
  const [isEdited, setIsEdited] = useState<boolean>(false)
  // Some HIP-3 markets only allow isolated margin.
  const isolatedOnly = isIsolatedOnly(perpsMeta?.universe.find((u) => u.name === selectedAsset))

  useEffect(() => {
    if (isolatedOnly) {
      setIsCross(false)
      return
    }
    if (!activeAssetData) return
    // Ignore a stale event for the previously selected market.
    if (selectedAsset && activeAssetData.coin !== selectedAsset) return
    if (isEdited) return
    setIsCross(activeAssetData.leverage.type === 'cross' ? true : false)
  }, [activeAssetData, isolatedOnly, selectedAsset])

  useEffect(() => {
    setIsEdited(false)
  }, [selectedAsset])

  return (
    <div
      className={cn(
        'flex w-full flex-1 items-center justify-between rounded-md',
        isRTL && 'flex-row-reverse'
      )}
    >
      <DropdownMenu>
        <DropdownMenuTrigger className="w-full h-8" asChild>
          <Button variant="outline">
            {isCross ? 'Cross' : 'Isolated'}
            <IconChevronDown className="size-3" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem
            disabled={isolatedOnly}
            onClick={() => {
              setIsCross(true)
              setIsEdited(true)
            }}
          >
            {isolatedOnly ? 'Cross (not available on this market)' : 'Cross'}
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => {
              setIsCross(false)
              setIsEdited(true)
            }}
          >
            {'Isolated'}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

export default MarginMode
