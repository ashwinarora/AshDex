'use client'
import { useMemo, useState } from 'react'
import BuyOrSell from './components/BuyOrSell'
import { SPOT_DELTA } from '@/utils/constants'
import { IPlaceOrderProps } from '.'
import { useAgentApproval } from '@/context/EstablishConnection'
import { useHyperliquidStore } from '@/store/HyperliquidStore'
import { useSpotMeta } from '@/hooks/useSpotMeta'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { IconRefresh, IconChevronDown, IconMinus, IconPlus } from '@tabler/icons-react'
import { DropdownMenuContent, DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { Input } from '@/components/ui/input'
import { DropdownMenu, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { ToggleGroupItem } from '@/components/ui/toggle-group'
import { Slider } from '@/components/ui/slider'
import { ToggleGroup } from '@/components/ui/toggle-group'
import { PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Popover } from '@/components/ui/popover'
import { useShallow } from 'zustand/react/shallow'
import { useUserFee } from '@/hooks/useUserFee'
import { useTradingAccount } from '@/hooks/useTradingAccount'
import { useWalletModal } from '@/context/WalletModalContext'
import { IconWallet } from '@tabler/icons-react'
import { buildScaleOrders, scaleLegs, validateScaleOrders } from '@/utils/orders/scale'
import type { LimitTif } from '@/utils/orders/price'
import TifSelect from './components/TifSelect'
import { submitScaleOrders } from './components/submitScaleOrders'
const isMatch = (a: string, b: string): boolean => a.split('-')[0] === b.split('-')[0]

const ScaleSpot = ({ selectedAsset, isRTL }: IPlaceOrderProps) => {
  const { spotState, allMids, sdkL1ActionClient } = useHyperliquidStore(
    useShallow((state) => ({
      spotState: state.spotState,
      allMids: state.allMids,
      sdkL1ActionClient: state.sdkL1ActionClient
    }))
  )
  const { data: spotMeta, spotKeyToName } = useSpotMeta()
  const [totalSize, setTotalSize] = useState<number>()
  const [startPrice, setStartPrice] = useState<string>()
  const [endPrice, setEndPrice] = useState<string>()
  const [totalOrders, setTotalOrders] = useState<number>(10)
  const [sizeSkew, setSizeSkew] = useState<number>(1)
  const [tif, setTif] = useState<LimitTif>('Gtc')
  const [isBuy, setIsBuy] = useState<boolean>(true)
  const [usdPercent, setUsdPercent] = useState(0)
  const { address } = useTradingAccount()
  const { openConnectWalletModal } = useWalletModal()
  const { isAgentApproved, currentFeeApproval, openModal: openAgentModal } = useAgentApproval()
  const { getOrderBuilder } = useUserFee()

  const selectedAssetName = useMemo(() => {
    return spotKeyToName.get(selectedAsset)
  }, [selectedAsset, spotKeyToName])

  const maxAllowed = useMemo(() => {
    if (!spotState) return 0
    // "Total Size" is in USDC on both sides, so a sell's max is the token
    // balance valued at the mid.
    if (isBuy) return Number(spotState?.balances?.find((b) => b.coin === 'USDC')?.total ?? 0)
    const tokens = Number(
      spotState?.balances?.find((b) => isMatch(b.coin, selectedAssetName))?.total ?? 0
    )
    return tokens * (Number(allMids[selectedAsset]) || 0)
  }, [spotState, selectedAssetName, isBuy, allMids, selectedAsset])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!spotMeta) return
    if (!currentFeeApproval) return
    if (
      !startPrice ||
      !endPrice ||
      !totalSize ||
      totalSize <= 0 ||
      totalOrders <= 0 ||
      !sizeSkew ||
      sizeSkew <= 0
    )
      return
    // Asset id from the spot universe itself. (Indexing the volume-filtered
    // spotAssetContext list, as before, could point at a different market.)
    const pair = spotMeta.universe.find((u) => u.name === selectedAsset)
    if (!pair) return
    const baseToken = spotMeta.tokens[pair.tokens[0]]
    const ordersData = buildScaleOrders({
      legs: scaleLegs({
        totalUsd: totalSize,
        startPrice: parseFloat(startPrice),
        endPrice: parseFloat(endPrice),
        count: totalOrders,
        skew: sizeSkew
      }),
      assetId: pair.index + SPOT_DELTA,
      isBuy,
      reduceOnly: false,
      tif,
      szDecimals: baseToken?.szDecimals ?? 0,
      isSpot: true
    })
    const problem = validateScaleOrders(ordersData, totalOrders)
    // Only an empty batch can't be sent; Hyperliquid decides on the rest.
    if (problem && ordersData.length === 0) {
      toast.error(problem)
      return
    }
    if (problem) toast.warning(problem)
    if (totalSize > Number(maxAllowed))
      toast.warning('Above your available balance; Hyperliquid may refuse it')
    await submitScaleOrders({
      client: sdkL1ActionClient,
      orders: ordersData,
      builder: getOrderBuilder()
    })
  }

  const handleUsdPercentChange = (percent: number) => {
    setUsdPercent(percent)
    if (isBuy) {
      const newTotal = (percent / 100) * Number(maxAllowed)
      setTotalSize(newTotal)
    } else {
      const newAmount = (percent / 100) * Number(maxAllowed)
      setTotalSize(newAmount * Number(maxAllowed))
    }
  }

  const handleTotalSizeChange = (value: number | undefined) => {
    setTotalSize(value)
    if (value !== undefined && Number(maxAllowed) > 0) {
      const newPercent = Math.min(100, Math.max(0, (value / Number(maxAllowed)) * 100))
      setUsdPercent(newPercent)
    } else {
      setUsdPercent(0)
    }
  }

  const handleIncrease = () => setTotalOrders((prev) => prev + 1)
  const handleDecrease = () => setTotalOrders((prev) => (prev > 0 ? prev - 1 : 0))
  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value ? parseInt(e.target.value, 10) : 0
    setTotalOrders(isNaN(value) ? 0 : value)
  }

  return (
    <div className="flex flex-col w-full h-full justify-between flex-1">
      <div className="flex flex-col gap-2 px-2 h-full w-full flex-1">
        <Separator className="my-1" orientation="horizontal" />
        <BuyOrSell
          isBuy={isBuy}
          setIsBuy={setIsBuy}
          isRTL={isRTL}
          isCross={false}
          setIsCross={() => {}}
        />
        <Separator orientation="horizontal" />
        <div className="flex flex-col gap-3">
          <label htmlFor="startPrice" className="text-xs text-white/70">
            {'Start Price'}
          </label>
          <div className="flex w-full gap-3 items-center">
            <Input
              aria-label="Start price"
              type="text"
              placeholder="0"
              value={startPrice ?? ''}
              onChange={(e) => setStartPrice(e.target.value)}
              className={cn('w-full text-end text-white placeholder:text-white')}
            />
            <DropdownMenu>
              <DropdownMenuTrigger disabled asChild>
                <Button
                  variant="outline"
                  size={'sm'}
                  disabled
                  className="text-xs w-16 flex items-center justify-start"
                  // className="flex items-center gap-1 ml-auto font-medium text-xs align-middle cursor-pointer"
                >
                  <p className="text-xs flex-1 w-full">{'USDC'}</p>
                  <IconChevronDown className="size-3" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-fit" align="end">
                <DropdownMenuItem onClick={() => {}}>
                  <p className="text-xs w-10 text-center">USDC</p>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
        <div className="flex flex-col gap-3">
          <label htmlFor="endPrice" className="text-xs text-white/70">
            {'End Price'}
          </label>
          <div className="flex w-full gap-3 items-center">
            <Input
              aria-label="End price"
              type="text"
              placeholder="0"
              value={endPrice ?? ''}
              onChange={(e) => {
                if (e.target.value === '' || e.target.value === '.') {
                  setEndPrice(e.target.value)
                }
                // Only allow numeric input with at most one decimal point
                if (!/^[0-9]*\.?[0-9]*$/.test(e.target.value)) {
                  return
                }
                setEndPrice(e.target.value)
              }}
              className={cn('w-full text-end text-white placeholder:text-white')}
            />
            <Button
              variant="outline"
              size={'sm'}
              className="text-xs w-16 bg-transparent hover:bg-transparent flex items-center justify-center"
              // className="flex items-center gap-1 ml-auto font-medium text-xs align-middle cursor-pointer"
              onClick={() => {}}
            >
              <IconRefresh className="size-3" />
              {'Last'}
            </Button>
            {/* */}
          </div>
        </div>
        <Separator orientation="horizontal" />
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <label htmlFor="percent" className="text-xs text-white/70">
              {'Total Size'}
            </label>
            <p className="text-xs text-white/20">
              {'Max'}: {Number(maxAllowed).toFixed(2)} USDC
            </p>
          </div>
          <div className="flex w-full gap-3 items-center">
            <Input
              aria-label="Total size"
              type="text"
              placeholder="0"
              value={totalSize ?? ''}
              onChange={(e) =>
                handleTotalSizeChange(e.target.value ? parseFloat(e.target.value) : undefined)
              }
              className={cn('w-full text-end text-white placeholder:text-white')}
            />
            <DropdownMenu>
              <DropdownMenuTrigger disabled asChild>
                <Button
                  variant="outline"
                  size={'sm'}
                  className="text-xs w-16 flex items-center justify-start"
                  // className="flex items-center gap-1 ml-auto font-medium text-xs align-middle cursor-pointer"
                >
                  <p className="text-xs flex-1 w-full">USDC</p>
                  <IconChevronDown className="size-3" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-fit" align="end">
                <DropdownMenuItem onClick={() => {}}>
                  <p className="text-xs w-10 text-center">USDC</p>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <div className="flex flex-1 flex-col gap-3 mt-1 w-full items-center justify-center">
            <Slider
              min={1}
              max={100}
              value={[usdPercent]}
              onValueChange={(value) => handleUsdPercentChange(value[0])}
              className="w-full"
            />
            <ToggleGroup
              size={'sm'}
              className="flex mt-1 items-center  justify-between w-full"
              type="single"
              value={usdPercent.toString()}
              onValueChange={(value) => value !== '' && handleUsdPercentChange(parseInt(value, 10))}
            >
              {[0, 25, 50, 75, 100].map((value, index) => (
                <ToggleGroupItem
                  key={`leverage-tick-${value}-${index}`}
                  value={value.toString()}
                  className={cn(
                    'first:rounded-l-md last:rounded-r-md cursor-pointer text-xs font-semibold data-[state=on]:bg-transparent transition-colors duration-150 focus:outline-none',
                    usdPercent === value ? 'bg-primary text-white' : 'bg-transparent text-white/70'
                  )}
                >
                  {value}%
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
        </div>
        <Separator orientation="horizontal" />
        <div className="flex items-center justify-center h-fit gap-1">
          <Popover>
            <PopoverTrigger asChild>
              <Button
                variant={'outline'}
                className={cn(
                  'bg-white/10 flex-1 text-xs',
                  totalOrders > 1 ? 'bg-accent text-accent-foreground' : 'bg-white/10 text-white/70'
                )}
                size={'sm'}
              >
                {'Order Count'}
                <IconChevronDown className="size-3" />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end">
              <div className="flex flex-col gap-3">
                <label htmlFor="orderCount" className="text-xs text-white/70">
                  {'Order Count'}
                </label>
                <div className="flex items-center gap-3 rounded-lg">
                  <Button onClick={handleDecrease} size={'sm'} variant={'outline'}>
                    <IconMinus className="size-3" />
                  </Button>
                  <Input
                    aria-label="Order count"
                    type="text"
                    value={totalOrders}
                    onChange={handleChange}
                    min={1}
                    max={100}
                    step={1}
                    className="text-white placeholder:text-white"
                  />
                  <Button onClick={handleIncrease} size={'sm'} variant={'outline'}>
                    <IconPlus className="size-3" />
                  </Button>
                </div>
              </div>
            </PopoverContent>
          </Popover>
          <Popover>
            <PopoverTrigger asChild>
              <Button
                variant={'outline'}
                className={cn(
                  'bg-white/10 flex-1 text-xs',
                  sizeSkew && sizeSkew > 0
                    ? 'bg-accent text-accent-foreground'
                    : 'bg-white/10 text-white/70'
                )}
                size={'sm'}
              >
                {'Skew'}
                <IconChevronDown className="size-3" />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end">
              <div className="flex flex-col gap-3">
                <label htmlFor="sizeSkew" className="text-xs text-white/70">
                  {'Size Skew'}
                </label>
                <div className="flex items-center gap-3 rounded-lg">
                  <Input
                    aria-label="Size skew"
                    type="text"
                    value={sizeSkew}
                    onChange={(e) => setSizeSkew(e.target.value ? parseFloat(e.target.value) : 0)}
                    placeholder="0"
                    className="text-white"
                  />
                </div>
              </div>
            </PopoverContent>
          </Popover>
        </div>
        <div className="flex justify-end">
          <TifSelect value={tif} onChange={setTif} options={['Gtc', 'Alo']} />
        </div>
      </div>
      <div className="w-full h-fit flex flex-col gap-3 my-3">
        <Separator orientation="horizontal" />
        <div className="w-full h-fit px-2">
          {!address ? (
            <Button
              onClick={openConnectWalletModal}
              size={'sm'}
              className="flex items-center gap-2"
            >
              <IconWallet className="size-4" />
              <span className="font-semibold">{'Connect Wallet'}</span>
            </Button>
          ) : !isAgentApproved || currentFeeApproval === 0 ? (
            <Button
              className="w-full font-semibold cursor-pointer"
              // className="flex items-center gap-1 ml-auto font-medium text-xs align-middle cursor-pointer"
              onClick={async () => openAgentModal()}
            >
              {'Enable Trading'}
            </Button>
          ) : (
            <Button className="w-full" onClick={handleSubmit} type="submit" disabled={!totalSize}>
              {isBuy ? 'Scale Buy' : 'Scale Sell'} ({totalOrders} {'Orders'})
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
export default ScaleSpot
