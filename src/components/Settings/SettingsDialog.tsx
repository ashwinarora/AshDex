'use client'
import { useState } from 'react'
import { create } from 'zustand'
import { IconSettings } from '@tabler/icons-react'
import { toast } from 'sonner'
import { useShallow } from 'zustand/react/shallow'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { useSettingsStore, type Settings } from '@/store/SettingsStore'
import { useQueryClient } from '@tanstack/react-query'
import { spotDustingKey, useSpotDustingOptOut } from '@/hooks/useSpotDusting'
import { useHyperliquidStore } from '@/store/HyperliquidStore'
import { useTradingAccount } from '@/hooks/useTradingAccount'
import { toastSdkError } from '@/lib/toastSdkError'

type Row = { key: keyof Settings; label: string; hint: string }

/** Open state, so the phone menu can open the dialog the header gear opens on desktop. */
export const useSettingsDialog = create<{ open: boolean; setOpen: (open: boolean) => void }>(
  (set) => ({
    open: false,
    setOpen: (open) => set({ open })
  })
)

const SECTIONS: { title: string; rows: Row[] }[] = [
  {
    title: 'Confirmations',
    rows: [
      {
        key: 'confirmOpenOrder',
        label: 'Confirm orders',
        hint: 'Review every order before it is sent.'
      },
      {
        key: 'confirmReverse',
        label: 'Confirm position reversal',
        hint: 'Show a summary before Reverse flips a position.'
      },
      {
        key: 'holdToCloseAll',
        label: 'Hold to confirm Close All',
        hint: 'Press and hold for a second to close every position.'
      }
    ]
  },
  {
    title: 'Safety',
    rows: [
      {
        key: 'transactionDelayProtection',
        label: 'Transaction delay protection',
        hint: 'Reject a trading action that reaches the exchange more than 10 s after you sent it.'
      },
      {
        key: 'verboseErrors',
        label: 'Verbose errors',
        hint: 'Show the raw exchange error under each error message.'
      }
    ]
  },
  {
    title: 'Order book',
    rows: [
      {
        key: 'orderBookClickSetsSize',
        label: 'Clicking a level sets the size',
        hint: 'A click fills in the price, and also the size at that level.'
      },
      {
        key: 'animateOrderBook',
        label: 'Animate depth bars',
        hint: 'Depth bars glide to their new size.'
      }
    ]
  },
  {
    title: 'Chart',
    rows: [
      {
        key: 'showFillsOnChart',
        label: 'Show fills on chart',
        hint: 'Mark your buys and sells on the candles.'
      },
      {
        key: 'showPositionPnlOnChart',
        label: 'Show position PnL on chart',
        hint: 'Add unrealized PnL to the entry line.'
      }
    ]
  },
  {
    title: 'Fill alerts',
    rows: [
      {
        key: 'fillToasts',
        label: 'Fill notifications',
        hint: 'A toast when a resting order or trigger fills.'
      },
      { key: 'fillSounds', label: 'Fill sounds', hint: 'A short tone with each fill alert.' },
      {
        key: 'backgroundFillNotifications',
        label: 'Notify while in another tab',
        hint: 'A system notification for fills while AshDex is in the background.'
      }
    ]
  }
]

/** Header ⚙: trader preferences, saved in this browser. */
const SettingsDialog = () => {
  const { open, setOpen } = useSettingsDialog()
  const settings = useSettingsStore(useShallow((s) => s))

  const toggle = async (key: keyof Settings, value: boolean) => {
    if (key === 'backgroundFillNotifications' && value) {
      if (typeof Notification === 'undefined') {
        toast.error('This browser does not support notifications')
        return
      }
      const permission =
        Notification.permission === 'default'
          ? await Notification.requestPermission()
          : Notification.permission
      if (permission !== 'granted') {
        toast.error('Notifications are blocked for this site in your browser settings')
        return
      }
    }
    settings.set(key, value)
  }

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        // On phones the header is full; Settings is in the menu instead (openSettings).
        className="size-8 p-0 hidden md:inline-flex"
        aria-label="Settings"
        data-testid="settings-button"
        onClick={() => setOpen(true)}
      >
        <IconSettings className="size-4" />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto" data-testid="settings-dialog">
          <DialogHeader>
            <DialogTitle>{'Settings'}</DialogTitle>
            <DialogDescription>{'Saved in this browser.'}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            {SECTIONS.map((section) => (
              <section key={section.title} className="flex flex-col gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-white/50">
                  {section.title}
                </h3>
                {section.rows.map((row) => (
                  <label
                    key={row.key}
                    className="flex items-start justify-between gap-4 cursor-pointer"
                  >
                    <span className="flex flex-col">
                      <span className="text-sm text-white">{row.label}</span>
                      <span className="text-xs text-white/50">{row.hint}</span>
                    </span>
                    <Switch
                      data-testid={`setting-${row.key}`}
                      checked={settings[row.key]}
                      onCheckedChange={(v) => void toggle(row.key, v)}
                    />
                  </label>
                ))}
              </section>
            ))}
            {open && <SpotDustingRow />}
            <Button
              variant="outline"
              size="sm"
              className="self-start"
              onClick={() => settings.reset()}
            >
              {'Restore defaults'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}

export default SettingsDialog

/**
 * Spot dusting is an account setting on Hyperliquid (not a browser one): spot
 * balances under the $10 minimum order are sold once a day ("Spot Dust
 * Conversion" fills) unless the account opts out.
 */
const SpotDustingRow = () => {
  const { address } = useTradingAccount()
  const sdkL1ActionClient = useHyperliquidStore((s) => s.sdkL1ActionClient)
  const queryClient = useQueryClient()
  const [busy, setBusy] = useState(false)
  const { data: optedOut, isLoading } = useSpotDustingOptOut()
  if (!address) return null

  const toggle = async (enabled: boolean) => {
    if (!sdkL1ActionClient) {
      toast.error('Enable trading to change account settings')
      return
    }
    setBusy(true)
    try {
      await sdkL1ActionClient.spotUser({ toggleSpotDusting: { optOut: !enabled } })
      queryClient.setQueryData(spotDustingKey(address), !enabled)
      toast.success(enabled ? 'Spot dusting turned on' : 'Spot dusting turned off')
    } catch (error) {
      toastSdkError(error, 'Could not change spot dusting')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-white/50">
        {'Account (saved on Hyperliquid)'}
      </h3>
      <label className="flex items-start justify-between gap-4 cursor-pointer">
        <span className="flex flex-col">
          <span className="text-sm text-white">{'Spot dusting'}</span>
          <span className="text-xs text-white/50">
            {'Once a day, sell spot balances worth less than $10 (the minimum order).'}
          </span>
        </span>
        <Switch
          data-testid="setting-spotDusting"
          disabled={isLoading || busy || optedOut === undefined}
          checked={optedOut === false}
          onCheckedChange={(v) => void toggle(v)}
        />
      </label>
    </section>
  )
}
