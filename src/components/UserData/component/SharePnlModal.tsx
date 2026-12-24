'use client'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import type { ClearinghouseStateResponse } from '@nktkas/hyperliquid/api/info'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { useHyperliquidStore } from '@/store/HyperliquidStore'
import { pnlCard, shareText, type PnlCard } from '@/utils/pnlCard'
import { SHARE_URL, X_POST_URL } from '@/config/noContact'

type Position = ClearinghouseStateResponse['assetPositions'][number]['position']

const W = 1200
const H = 630
const GREEN = '#10b981'
const RED = '#f43f5e'
const ACCENT = '#ff6b35'

function draw(ctx: CanvasRenderingContext2D, card: PnlCard, showPnl: boolean, note: string) {
  const bg = ctx.createLinearGradient(0, 0, W, H)
  bg.addColorStop(0, '#0f1216')
  bg.addColorStop(1, card.positive ? '#0d2a22' : '#2a0f17')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, W, H)
  // A soft accent glow in the corner.
  const glow = ctx.createRadialGradient(W - 120, 90, 10, W - 120, 90, 420)
  glow.addColorStop(0, 'rgba(255,107,53,0.25)')
  glow.addColorStop(1, 'rgba(255,107,53,0)')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, W, H)

  ctx.textBaseline = 'alphabetic'
  ctx.font = '700 44px Inter, system-ui, sans-serif'
  ctx.fillStyle = '#ffffff'
  ctx.fillText('Ash', 64, 96)
  const ash = ctx.measureText('Ash').width
  ctx.fillStyle = ACCENT
  ctx.fillText('Dex', 64 + ash, 96)

  ctx.font = '600 40px Inter, system-ui, sans-serif'
  ctx.fillStyle = '#ffffff'
  const market = card.dex ? `${card.market}  ·  ${card.dex}` : card.market
  ctx.fillText(market, 64, 190)
  ctx.font = '600 32px Inter, system-ui, sans-serif'
  ctx.fillStyle = card.side === 'Long' ? GREEN : RED
  ctx.fillText(`${card.side} ${card.leverage}`, 64, 240)

  ctx.font = '800 150px Inter, system-ui, sans-serif'
  ctx.fillStyle = card.positive ? GREEN : RED
  ctx.fillText(card.roe, 56, 410)
  if (showPnl) {
    ctx.font = '600 44px Inter, system-ui, sans-serif'
    ctx.fillText(card.pnl, 64, 470)
  }

  ctx.font = '500 28px Inter, system-ui, sans-serif'
  ctx.fillStyle = '#8b929e'
  ctx.fillText('Entry', 64, 548)
  ctx.fillText('Mark', 344, 548)
  ctx.font = '600 32px Inter, system-ui, sans-serif'
  ctx.fillStyle = '#ffffff'
  ctx.fillText(card.entry, 64, 590)
  ctx.fillText(card.mark, 344, 590)

  if (note) {
    ctx.font = 'italic 500 30px Inter, system-ui, sans-serif'
    ctx.fillStyle = '#e5e7eb'
    ctx.textAlign = 'right'
    ctx.fillText(note.slice(0, 60), W - 64, 548)
    ctx.textAlign = 'left'
  }
  ctx.font = '500 26px Inter, system-ui, sans-serif'
  ctx.fillStyle = '#8b929e'
  ctx.textAlign = 'right'
  ctx.fillText(SHARE_URL.replace('https://', ''), W - 64, 590)
  ctx.textAlign = 'left'
}

/** A shareable image of a position's return (HL's "Share PnL"). */
const SharePnlModal = ({ position, onClose }: { position?: Position; onClose: () => void }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [showPnl, setShowPnl] = useState(true)
  const [note, setNote] = useState('')
  const markPx = useHyperliquidStore((s) => {
    if (!position) return 0
    const i = s.perpsMeta?.universe.findIndex((u) => u.name === position.coin) ?? -1
    return Number(
      (i >= 0 ? s.perpAssetContext[i]?.markPx : undefined) ?? s.allMids[position.coin] ?? 0
    )
  })
  const card = position
    ? pnlCard({
        coin: position.coin,
        szi: position.szi,
        entryPx: position.entryPx,
        markPx,
        leverage: position.leverage.value,
        unrealizedPnl: position.unrealizedPnl,
        returnOnEquity: position.returnOnEquity
      })
    : null

  // Redraw on every change; the canvas is the preview.
  useEffect(() => {
    const ctx = canvasRef.current?.getContext('2d')
    if (ctx && card) draw(ctx, card, showPnl, note)
  })

  const blob = () =>
    new Promise<Blob | null>(
      (resolve) => canvasRef.current?.toBlob(resolve, 'image/png') ?? resolve(null)
    )

  const save = async () => {
    const b = await blob()
    if (!b || !card) return
    const a = document.createElement('a')
    a.href = URL.createObjectURL(b)
    a.download = `ashdex-${card.market}-${card.roe}.png`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  const copy = async () => {
    const b = await blob()
    if (!b) return
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': b })])
      toast.success('Image copied')
    } catch {
      toast.error('This browser cannot copy images; use Save image instead')
    }
  }

  const shareOnX = () => {
    if (!X_POST_URL || !card || !position) return
    const url = `${SHARE_URL}/${encodeURIComponent(position.coin)}`
    window.open(
      `${X_POST_URL}?text=${encodeURIComponent(shareText(card, showPnl))}&url=${encodeURIComponent(url)}`,
      '_blank',
      'noopener,noreferrer'
    )
  }

  return (
    <Dialog open={!!position} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl flex flex-col gap-3" data-testid="share-pnl-dialog">
        <DialogHeader>
          <DialogTitle>{'Share PnL'}</DialogTitle>
        </DialogHeader>
        <canvas
          ref={canvasRef}
          width={W}
          height={H}
          className="w-full rounded-md"
          data-testid="share-pnl-canvas"
        />
        <div className="flex items-center gap-3 flex-wrap">
          <label className="flex items-center gap-2 text-xs text-white/70">
            <Switch
              checked={showPnl}
              onCheckedChange={setShowPnl}
              data-testid="share-pnl-show-amount"
            />
            {'Show PnL amount'}
          </label>
          <Input
            className="flex-1 min-w-40 text-sm"
            placeholder="Add a note (optional)"
            maxLength={60}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
        <div className="flex gap-2 flex-wrap">
          <Button variant="outline" onClick={save} data-testid="share-pnl-save">
            {'Save image'}
          </Button>
          <Button variant="outline" onClick={copy}>
            {'Copy image'}
          </Button>
          {X_POST_URL && <Button onClick={shareOnX}>{'Share on X'}</Button>}
        </div>
      </DialogContent>
    </Dialog>
  )
}

export default SharePnlModal
