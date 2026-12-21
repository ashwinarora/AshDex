'use client'
import { useState, FC, useEffect, useRef } from 'react'
import { useRouter, usePathname } from 'next/navigation'
import { useConnection, useDisconnect } from 'wagmi'
import Image from 'next/image'
import { truncateAddress } from '@/utils/utils'
import { useWalletModal } from '@/context/WalletModalContext'
import { toast } from 'sonner'
import BridgeButton from './Bridge/BridgeButton'
import NetworkSwitchButton from './NetworkSwitchButton'
import FaucetButton from './Faucet/FaucetButton'
import { useTreasuryLinkOut } from './Treasury/TreasuryLinkOut'
import AccountPill from './Treasury/AccountPill'
import SettingsDialog, { useSettingsDialog } from './Settings/SettingsDialog'
import ashdexLogo from '@/assets/images/logo.svg'
import { NavigationMenu, NavigationMenuItem, NavigationMenuLink } from './ui/navigation-menu'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuSeparator,
  DropdownMenuItem,
  DropdownMenuTrigger
} from './ui/dropdown-menu'
import { Button } from './ui/button'
import { cn } from '@/lib/utils'
import { isTestnet } from '@/utils/constants'
import {
  IconChevronDown,
  IconCopy,
  IconLogout,
  IconMenu,
  IconStackPop,
  IconWallet,
  IconBuildingBridge
} from '@tabler/icons-react'
import WithdrawModal from './DepositWithdraw/WithdrawModal'
import { useScreenSize } from '@/hooks/useScreenSize'
import BridgeModal from './Bridge/BridgeModal'
import { useAccountAbstraction } from '@/store/HyperliquidStore'
import { NO_CONTACT } from '@/config/noContact'

type MenuItem = {
  /** Only in the top bar on very wide screens; otherwise under More. */
  wideOnly?: boolean
  name: string
  path: string
  isComingSoon?: boolean
}

const Header: FC = () => {
  const router = useRouter()
  const pathname = usePathname()
  const disconnect = useDisconnect()
  const { address, isConnected } = useConnection()
  const [mounted, setMounted] = useState(false)
  const [isWithdrawOpen, setIsWithdrawOpen] = useState(false)
  const [isBridgeModalOpen, setIsBridgeModalOpen] = useState(false)
  const { openConnectWalletModal } = useWalletModal()
  const { isTreasury, hrefFor } = useTreasuryLinkOut()
  const treasuryWithdrawHref = hrefFor('withdraw3')
  const { isMobile, isTablet } = useScreenSize()

  const [isDropdownOpen, setIsDropdownOpen] = useState(false)
  const buttonRef = useRef<HTMLButtonElement | null>(null)
  const dropdownRef = useRef<HTMLDivElement | null>(null)
  const walletId = address

  useEffect(() => {
    setMounted(true)
  }, [])

  const isWalletConnected = mounted && isConnected && !!walletId
  const accountAbstraction = useAccountAbstraction()
  const modeLabel =
    accountAbstraction === 'unifiedAccount'
      ? 'Unified'
      : accountAbstraction === 'portfolioMargin'
        ? 'Portfolio margin'
        : null

  const desktopMenu: MenuItem[] = [
    { name: 'Futures', path: '/', isComingSoon: false },
    { name: 'Spot', path: '/spot', isComingSoon: false },
    { name: 'Outcomes', path: '/outcomes', isComingSoon: false },
    { name: 'Portfolio', path: '/portfolio', isComingSoon: false },
    { name: 'Earn', path: '/earn', isComingSoon: false, wideOnly: true },
    { name: 'Vaults', path: '/vaults', isComingSoon: false, wideOnly: true }
  ]

  // Less-travelled pages and outside links live under "More" (Hyperliquid's layout).
  const moreMenu: { name: string; path: string; external?: boolean }[] = [
    { name: 'Staking', path: '/staking' },
    { name: 'Funding comparison', path: '/funding' },
    { name: 'Leaderboard', path: '/leaderboard' },
    { name: 'Fees', path: '/account?tab=fees' },
    { name: 'Referrals', path: '/account?tab=referrals' },
    { name: 'Sub-accounts', path: '/account?tab=sub-accounts' },
    { name: 'API wallets', path: '/account?tab=api' },
    { name: 'Builder fees', path: '/account?tab=builders' },
    {
      name: 'Explorer',
      path: `${isTestnet ? 'https://app.hyperliquid-testnet.xyz' : 'https://app.hyperliquid.xyz'}/explorer`,
      external: true
    },
    {
      name: 'Hyperliquid docs',
      path: 'https://hyperliquid.gitbook.io/hyperliquid-docs',
      external: true
    }
  ]
  const openMore = (item: (typeof moreMenu)[number]) =>
    item.external ? window.open(item.path, '_blank', 'noopener,noreferrer') : router.push(item.path)

  const mobileMenu: MenuItem[] = desktopMenu

  const getActiveMenu = (pathname: string, menu: { name: string; path: string }[]) => {
    if (
      pathname === '/' ||
      pathname === '' ||
      (pathname.startsWith('/') &&
        pathname.split('/').length > 1 &&
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        !isNaN(pathname.split('/')[1]?.charAt(0) as any))
    )
      return 'Futures'

    const firstSegment = pathname?.split('/')[1]

    if (firstSegment === 'spot') return 'Spot'
    if (firstSegment === 'outcomes') return 'Outcomes'

    return menu.find((item) => item?.path?.split('/')[1] === firstSegment)?.name
  }
  const activeMenu = getActiveMenu(pathname ?? '', mobileMenu)

  const handleCopy = () => {
    if (walletId) navigator.clipboard.writeText(walletId)
    toast.success('Copied to clipboard')
  }

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(event.target as Node) &&
        buttonRef.current &&
        !buttonRef.current.contains(event.target as Node)
      ) {
        setIsDropdownOpen(false)
      }
    }

    if (isDropdownOpen) {
      document.addEventListener('mousedown', handleClickOutside)
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [isDropdownOpen])

  return (
    <div className="top-0 z-40 sticky flex justify-between items-center bg-secondary backdrop-filter backdrop-blur-xl px-4 w-full h-12">
      <div
        onClick={() => router.push('/')}
        className="flex items-center gap-2 pr-4 rounded-md text-white text-2xl font-semibold cursor-pointer"
      >
        <Image
          style={{ width: 22, height: 'auto' }}
          src={ashdexLogo}
          alt="AshDex"
          className="w-6 h-6"
        />
        <span className="tracking-tight">
          <span className="text-text-1">Ash</span>
          <span className="text-text-3">Dex</span>
        </span>
      </div>
      <div className="h-full flex-1 w-full md:w-fit flex px-2 items-center md:!justify-start justify-end">
        {/* Below desktop width the full nav doesn't fit beside the account buttons. */}
        {isMobile || isTablet ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant={'outline'}
                size={'sm'}
                className="flex size-8 text-white text-xs items-center gap-2"
              >
                <IconMenu className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="min-w-48 w-fit" align="end">
              {desktopMenu?.map(({ name, path, isComingSoon }) => {
                if (isComingSoon) {
                  return (
                    <DropdownMenuItem
                      disabled
                      key={name}
                      className="flex items-center justify-between"
                    >
                      {name}
                      <span className="!text-[10px] p-0.5 px-1.5 bg-primary/50 rounded-md text-white">
                        Coming Soon
                      </span>
                    </DropdownMenuItem>
                  )
                }
                return (
                  <DropdownMenuItem
                    key={name}
                    onClick={() => router.push(path)}
                    className="flex items-center justify-between"
                  >
                    {name}
                  </DropdownMenuItem>
                )
              })}
              <DropdownMenuSeparator />
              {moreMenu.map((item) => (
                <DropdownMenuItem key={item.name} onClick={() => openMore(item)}>
                  {item.name}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                data-testid="menu-settings"
                onClick={() => useSettingsDialog.getState().setOpen(true)}
              >
                {'Settings'}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <NavigationMenu className="h-full md:flex hidden w-full items-center justify-start">
            {desktopMenu?.map(({ name, path, isComingSoon, wideOnly }) =>
              isComingSoon ? (
                // Render as an anchor with aria-disabled=true so screen readers
                // announce it as a disabled nav target, not as plain text.
                // No href = not activatable; onClick prevented for good measure.
                <a
                  key={name}
                  role="link"
                  aria-disabled="true"
                  onClick={(e) => e.preventDefault()}
                  className="h-full flex flex-row gap-2 text-white items-center justify-center w-fit px-6 text-sm cursor-not-allowed opacity-70"
                >
                  {name}
                  <span className="!text-[10px] p-0.5 px-1.5 bg-primary/50 rounded-md text-white">
                    Coming Soon
                  </span>
                </a>
              ) : (
                <NavigationMenuItem
                  className={cn(
                    'h-full items-center justify-center w-24',
                    wideOnly ? 'hidden 2xl:flex' : 'flex'
                  )}
                  key={name}
                >
                  <NavigationMenuLink
                    href={path}
                    className={cn(
                      'text-white hover:text-white text-sm h-full w-full flex items-center justify-center rounded-none',
                      activeMenu === name && 'text-primary hover:text-primary font-semibold'
                    )}
                  >
                    {name}
                  </NavigationMenuLink>
                </NavigationMenuItem>
              )
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  data-testid="nav-more"
                  className={cn(
                    'h-full px-4 text-sm flex items-center gap-1 text-white hover:text-white',
                    (pathname?.startsWith('/staking') ||
                      pathname?.startsWith('/earn') ||
                      pathname?.startsWith('/vaults') ||
                      pathname?.startsWith('/account') ||
                      pathname?.startsWith('/funding') ||
                      pathname?.startsWith('/leaderboard')) &&
                      'text-primary font-semibold'
                  )}
                >
                  {'More'}
                  <IconChevronDown className="size-3" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="min-w-44">
                {desktopMenu
                  .filter((item) => item.wideOnly)
                  .map((item) => (
                    <DropdownMenuItem
                      key={item.name}
                      className="2xl:hidden"
                      onClick={() => router.push(item.path)}
                    >
                      {item.name}
                    </DropdownMenuItem>
                  ))}
                {moreMenu.map((item) => (
                  <DropdownMenuItem
                    key={item.name}
                    onClick={() => openMore(item)}
                    data-testid={`nav-more-${item.name}`}
                  >
                    {item.name}
                    {item.external && <span className="ml-auto text-white/40">{'↗'}</span>}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </NavigationMenu>
        )}
      </div>
      <div className="flex items-center gap-1.5 md:gap-2">
        {/* The other network's deployment is a normal-mode site. */}
        {!NO_CONTACT && <NetworkSwitchButton />}
        <FaucetButton />
        {!isMobile && <BridgeButton />}
        <AccountPill />
        <SettingsDialog />
        {isWalletConnected ? (
          <div className="flex items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant={'outline'}
                  size={'sm'}
                  className="flex text-white text-xs items-center gap-2"
                  data-testid="header-wallet-button"
                >
                  {modeLabel && (
                    <span
                      // Below sm the header has no room; the mode shows in this menu instead.
                      className="max-sm:hidden rounded-sm bg-primary/20 text-primary text-[10px] px-1.5 py-0.5 font-medium"
                      data-testid="header-account-mode"
                      title={
                        accountAbstraction === 'unifiedAccount'
                          ? 'Unified account: one balance backs spot and cross perps.'
                          : 'Portfolio margin: pooled collateral across eligible assets.'
                      }
                    >
                      {modeLabel}
                    </span>
                  )}
                  <span className="max-xl:hidden flex font-medium  truncate">
                    {truncateAddress(walletId!)}
                  </span>
                  <IconChevronDown className="size-3" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-56" align="end">
                {modeLabel && (
                  <DropdownMenuItem disabled className="sm:hidden text-primary">
                    {`${modeLabel} account`}
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onClick={handleCopy}>
                  <IconCopy className="size-4 text-inherit" />
                  Copy Address
                </DropdownMenuItem>

                <DropdownMenuItem onClick={openConnectWalletModal}>
                  <IconWallet className="size-4 text-inherit" />
                  Switch Wallet
                </DropdownMenuItem>

                {!isTreasury ? (
                  <DropdownMenuItem onClick={() => setIsWithdrawOpen(true)}>
                    <IconStackPop className="size-4 text-inherit" />
                    Withdraw
                  </DropdownMenuItem>
                ) : (
                  treasuryWithdrawHref && (
                    <DropdownMenuItem asChild>
                      <a
                        href={treasuryWithdrawHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Propose in hl-tools"
                        data-testid="treasury-link-withdraw3"
                      >
                        <IconStackPop className="size-4 text-inherit" />
                        Withdraw in hl-tools
                      </a>
                    </DropdownMenuItem>
                  )
                )}

                {isMobile && (
                  <DropdownMenuItem onClick={() => setIsBridgeModalOpen(true)}>
                    <IconBuildingBridge className="size-4 text-inherit" />
                    Bridge
                  </DropdownMenuItem>
                )}

                <DropdownMenuItem
                  onClick={() => {
                    disconnect.mutate()
                  }}
                  variant="destructive"
                >
                  <IconLogout className="size-4 text-inherit" />
                  Disconnect
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        ) : (
          <Button onClick={openConnectWalletModal} size={'sm'} className="flex items-center gap-2">
            <IconWallet className="size-4" />
            {/* Icon only on phones; the name stays for screen readers. */}
            <span className="text-xs max-sm:sr-only">Connect Wallet</span>
          </Button>
        )}
      </div>
      <WithdrawModal isOpen={isWithdrawOpen} onClose={() => setIsWithdrawOpen(!isWithdrawOpen)} />
      <BridgeModal isOpen={isBridgeModalOpen} onClose={() => setIsBridgeModalOpen(false)} />
    </div>
  )
}

export default Header
