'use client'

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { useConnection } from 'wagmi'
import { useShallow } from 'zustand/react/shallow'
import type { Hex } from 'viem'
import { toast } from 'sonner'
import { IconExternalLink } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { useHyperliquidStore } from '@/store/HyperliquidStore'
import {
  HLTOOLS_APP_URL,
  HYPERLIQUID_NETWORK,
  isTestnet,
  MAINNET_APP_URL,
  TESTNET_APP_URL
} from '@/utils/constants'
import { truncateAddress } from '@/utils/utils'
import type { HyperliquidNetwork } from '@/utils/tradingAccount'
import {
  importTreasuryAgent,
  loadTreasuryAgent,
  removeTreasuryAgent,
  saveTreasuryAgent,
  setTreasuryAgentValidUntil,
  type TreasuryAgentRecord
} from '@/utils/treasury/agentKey'
import { treasuryAgentStatus } from '@/utils/treasury/agentStatus'
import {
  findListing,
  handoffSlot,
  listedAgentName,
  parseHandoff,
  stripHash,
  type Handoff,
  type HandoffSlot
} from '@/utils/treasury/handoff'
import {
  buildApproveAgentProposeUrl,
  buildEnableTradingUrl,
  buildRemoveAgentProposeUrl
} from '@/utils/treasury/proposeLink'
import {
  isHexAddress,
  parseTreasuryRoute,
  siblingTreasuryUrl,
  treasuryPageHref
} from '@/utils/treasury/route'
import ImportKeyForm from './ImportKeyForm'
import ExportKey from './ExportKey'

// While waiting for the co-signers, re-read extraAgents this often (and on focus).
const AGENTS_REFETCH_MS = 30_000

const Card = ({ children, testId }: { children: ReactNode; testId?: string }) => (
  <section className="bg-secondary rounded-md p-4 flex flex-col gap-3" data-testid={testId}>
    {children}
  </section>
)

const formatDate = (ms: number) =>
  new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

/**
 * `/treasury`: pick a treasury, check it is a multisig, then show where this
 * browser's trading key stands. hl-tools' handoff link (`#key=…`) lands here.
 */
const TreasurySetup = () => {
  const searchParams = useSearchParams()
  // `undefined` until the hash is read and stripped. Nothing below renders
  // before that, so no other code on this page sees the key in the URL.
  const [handoff, setHandoff] = useState<Handoff>()
  useLayoutEffect(() => {
    const { hash, href, search } = window.location
    if (hash) window.history.replaceState(window.history.state, '', stripHash(href))
    setHandoff(
      parseHandoff({
        hash,
        params: new URLSearchParams(search),
        buildNetwork: HYPERLIQUID_NETWORK
      })
    )
  }, [])

  const route = useMemo(() => parseTreasuryRoute(searchParams, HYPERLIQUID_NETWORK), [searchParams])
  // A plain link for the other network opens the sibling AshDex. A handoff
  // link does not: its key is dropped here, never forwarded.
  const siblingUrl =
    handoff?.kind === 'none' && route.kind === 'otherNetwork'
      ? siblingTreasuryUrl(isTestnet ? MAINNET_APP_URL : TESTNET_APP_URL, searchParams.toString())
      : null

  useEffect(() => {
    if (siblingUrl) window.location.replace(siblingUrl)
  }, [siblingUrl])

  const title = <h1 className="text-2xl font-semibold text-white">{'Trade for a treasury'}</h1>

  if (handoff === undefined) {
    return (
      <>
        {title}
        <p className="text-sm">{'Loading…'}</p>
      </>
    )
  }

  if (handoff.kind === 'otherNetwork') {
    return (
      <>
        {title}
        <Card testId="treasury-handoff-other-network">
          <p className="text-white">{`This link is for ${handoff.network}: open it again from hl-tools.`}</p>
        </Card>
      </>
    )
  }

  if (handoff.kind === 'valid') {
    return (
      <>
        {title}
        <ReceiveKey handoff={handoff} />
      </>
    )
  }

  return (
    <>
      {title}
      {handoff.kind === 'invalid' && (
        <Card testId="treasury-handoff-invalid">
          <p className="text-white">{handoff.reason}</p>
        </Card>
      )}
      {route.kind === 'invalid' && (
        <Card testId="treasury-invalid">
          <p>{route.reason}</p>
        </Card>
      )}
      {route.kind === 'otherNetwork' && (
        <Card testId="treasury-other-network">
          <p>
            {siblingUrl
              ? `This link is for ${route.network}. Opening the ${route.network} AshDex…`
              : `This link is for ${route.network}, but this AshDex runs on ${HYPERLIQUID_NETWORK}.`}
          </p>
        </Card>
      )}
      {route.kind === 'pick' && <PickTreasury network={route.network} />}
      {route.kind === 'treasury' && (
        <TreasuryPanel
          key={route.treasury}
          network={route.network}
          treasury={route.treasury}
          // A rejected handoff names an agent this browser never got.
          linkAgent={handoff.kind === 'invalid' ? null : route.agent}
        />
      )}
    </>
  )
}

/**
 * Store the key from a valid handoff link, then show the treasury. Reads
 * extraAgents first so the stored record carries the listed name and expiry.
 * If that read fails the key is stored anyway: the URL no longer holds it.
 */
const ReceiveKey = ({ handoff }: { handoff: Extract<Handoff, { kind: 'valid' }> }) => {
  const { network, treasury, agent, privateKey } = handoff
  const { sdkInfoClient, applyAgent } = useHyperliquidStore(
    useShallow((s) => ({ sdkInfoClient: s.sdkInfoClient, applyAgent: s.applyAgent }))
  )
  const agents = useQuery({
    queryKey: ['treasuryExtraAgents', treasury],
    queryFn: () => sdkInfoClient!.extraAgents({ user: treasury }),
    enabled: !!sdkInfoClient,
    retry: 1
  })
  const [slot, setSlot] = useState<HandoffSlot & { previousLive: boolean }>()
  // Store once, even when React re-runs effects (Strict Mode): a second run
  // would find the key already there and report "Already set up".
  const stored = useRef(false)
  useEffect(() => {
    if (stored.current || agents.isPending) return
    stored.current = true
    const listed = agents.data ?? []
    const now = Date.now()
    const result = handoffSlot({
      existing: loadTreasuryAgent(localStorage, network, treasury),
      privateKey,
      listing: findListing(listed, agent),
      now
    })
    saveTreasuryAgent(localStorage, network, treasury, result.record)
    // Re-select the signing agent in case this treasury is the one being traded.
    applyAgent()
    const previous = result.previous && findListing(listed, result.previous.address)
    setSlot({
      ...result,
      previousLive: !!previous && (previous.validUntil === null || previous.validUntil > now)
    })
  }, [agents.isPending, agents.data, network, treasury, agent, privateKey, applyAgent])

  if (!slot) return <p className="text-sm">{'Saving the trading key…'}</p>

  return (
    <>
      {slot.outcome === 'same' && (
        <Card testId="treasury-handoff-same">
          <p className="text-white">{'Already set up.'}</p>
        </Card>
      )}
      {slot.outcome === 'replaced' && slot.previous && (
        <Card testId="treasury-handoff-replaced">
          <p className="text-white">
            {slot.previousLive
              ? `This replaces the key this browser held for the treasury (API wallet ${truncateAddress(slot.previous.address)}). The old key stays approved on Hyperliquid until it expires or is removed.`
              : `This replaces the key this browser held for the treasury (API wallet ${truncateAddress(slot.previous.address)}).`}
          </p>
          {slot.previousLive && slot.previous.name && (
            <RemoveAgentLink network={network} treasury={treasury} agentName={slot.previous.name} />
          )}
        </Card>
      )}
      <TreasuryPanel network={network} treasury={treasury} linkAgent={null} />
    </>
  )
}

const PickTreasury = ({ network }: { network: HyperliquidNetwork }) => {
  const router = useRouter()
  const [value, setValue] = useState('')
  const valid = isHexAddress(value.trim())
  return (
    <Card testId="treasury-pick">
      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (valid) router.push(treasuryPageHref(network, value.trim().toLowerCase() as Hex))
        }}
      >
        <label htmlFor="treasury-address" className="text-sm">
          {'Treasury address (a Hyperliquid multi-sig account)'}
        </label>
        <input
          id="treasury-address"
          name="treasury-address"
          autoComplete="off"
          spellCheck={false}
          placeholder="0x…"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="h-8 w-full rounded-md border bg-white/10 px-3 text-sm text-white font-mono"
          data-testid="treasury-address-input"
        />
        <Button type="submit" disabled={!valid} className="w-fit">
          {'Continue'}
        </Button>
      </form>
    </Card>
  )
}

const TreasuryPanel = ({
  network,
  treasury,
  linkAgent
}: {
  network: HyperliquidNetwork
  treasury: Hex
  linkAgent: Hex | null
}) => {
  const sdkInfoClient = useHyperliquidStore((s) => s.sdkInfoClient)
  const { address: wallet } = useConnection()

  const signers = useQuery({
    queryKey: ['multiSigSigners', treasury],
    queryFn: () => sdkInfoClient!.userToMultiSigSigners({ user: treasury }),
    enabled: !!sdkInfoClient
  })

  if (signers.isPending) return <p className="text-sm">{'Checking the treasury…'}</p>
  if (signers.isError) {
    return (
      <Card>
        <p>{'Could not read this account from Hyperliquid.'}</p>
        <Button size="sm" variant="outline" className="w-fit" onClick={() => signers.refetch()}>
          {'Try again'}
        </Button>
      </Card>
    )
  }
  if (!signers.data) {
    return (
      <Card testId="treasury-not-multisig">
        <p>{'This account is not a multi-sig treasury'}</p>
      </Card>
    )
  }

  const { authorizedUsers, threshold } = signers.data
  const isSigner = !!wallet && authorizedUsers.some((u) => u.toLowerCase() === wallet.toLowerCase())

  return (
    <>
      <Card testId="treasury-signers">
        <p className="text-white font-mono text-sm break-all">{treasury}</p>
        <p className="text-white" data-testid="treasury-threshold">
          {`${threshold} of ${authorizedUsers.length} signers`}
        </p>
        <ul className="flex flex-col gap-1 text-xs font-mono" data-testid="treasury-signer-list">
          {authorizedUsers.map((u) => (
            <li key={u} className="w-fit max-w-full rounded bg-white/10 px-2 py-0.5 break-all">
              {u}
            </li>
          ))}
        </ul>
        {wallet && (
          <p className="text-sm" data-testid="treasury-signer-status">
            {isSigner
              ? "You're a signer of this treasury."
              : "You're not a signer: a signer enables trading in hl-tools."}
          </p>
        )}
      </Card>
      <KeyPanel network={network} treasury={treasury} linkAgent={linkAgent} />
    </>
  )
}

const KeyPanel = ({
  network,
  treasury,
  linkAgent
}: {
  network: HyperliquidNetwork
  treasury: Hex
  linkAgent: Hex | null
}) => {
  const router = useRouter()
  const { sdkInfoClient, setTreasury, applyAgent } = useHyperliquidStore(
    useShallow((s) => ({
      sdkInfoClient: s.sdkInfoClient,
      setTreasury: s.setTreasury,
      applyAgent: s.applyAgent
    }))
  )
  // `undefined` until read from localStorage on the client.
  const [record, setRecord] = useState<TreasuryAgentRecord | null | undefined>(undefined)
  const [importing, setImporting] = useState(false)

  useEffect(() => {
    setRecord(loadTreasuryAgent(localStorage, network, treasury))
  }, [network, treasury])

  const agents = useQuery({
    queryKey: ['treasuryExtraAgents', treasury],
    queryFn: () => sdkInfoClient!.extraAgents({ user: treasury }),
    enabled: !!sdkInfoClient,
    refetchInterval: AGENTS_REFETCH_MS,
    refetchOnWindowFocus: true
  })

  const status = treasuryAgentStatus({
    keyAddress: record?.address,
    cachedValidUntil: record?.validUntil,
    extraAgents: agents.data ?? [],
    now: Date.now()
  })

  // Remember the expiry (and the name, for a key handed over before it was
  // listed) once seen live, so a later disappearance reads as "removed".
  const readyValidUntil = status.status === 'ready' ? status.validUntil : null
  const readyName = status.status === 'ready' ? listedAgentName(status.name) : ''
  useEffect(() => {
    if (readyValidUntil == null || !record) return
    if (record.validUntil === readyValidUntil && (record.name || !readyName)) return
    setRecord(
      setTreasuryAgentValidUntil(localStorage, network, treasury, readyValidUntil, readyName)
    )
    applyAgent()
  }, [readyValidUntil, readyName, record, network, treasury, applyAgent])

  const importKey = (privateKey: string) => {
    try {
      setRecord(
        importTreasuryAgent({
          storage: localStorage,
          network,
          treasury,
          privateKey,
          name: record?.name || undefined
        })
      )
      setImporting(false)
      // Keep the store in step if this treasury is the one being traded.
      applyAgent()
      agents.refetch()
      toast.success('Key imported')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not import the key')
    }
  }

  const removeKey = () => {
    removeTreasuryAgent(localStorage, network, treasury)
    setRecord(null)
    applyAgent()
    toast.success('Key removed from this browser')
  }

  const startTrading = () => {
    setTreasury({ address: treasury, network })
    router.push('/')
  }

  if (record === undefined || agents.isPending) {
    return <p className="text-sm">{'Checking this browser’s key…'}</p>
  }

  const mismatch =
    !!linkAgent && !!record && record.address.toLowerCase() !== linkAgent.toLowerCase()

  // Getting a (new) key: hl-tools makes it; a key from elsewhere can be imported.
  const getKey = importing ? (
    <ImportKeyForm onImport={importKey} onCancel={() => setImporting(false)} />
  ) : (
    <div className="flex flex-wrap items-center gap-2">
      <EnableTradingLink network={network} treasury={treasury} />
      <Button variant="outline" onClick={() => setImporting(true)} data-testid="treasury-import">
        {'I have a private key'}
      </Button>
    </div>
  )

  const keyLine = record && (
    <p className="text-xs font-mono break-all" data-testid="treasury-key">
      {record.name
        ? `API wallet ${record.address} · "${record.name}"`
        : `API wallet ${record.address}`}
    </p>
  )

  return (
    <>
      <Card testId={`treasury-state-${mismatch ? 'mismatch' : status.status}`}>
        {mismatch && (
          <>
            <p className="text-white">
              {`This browser holds a different key for this treasury: the link names ${truncateAddress(linkAgent!)}, this browser holds ${truncateAddress(record!.address)}.`}
            </p>
            {getKey}
          </>
        )}

        {!mismatch && status.status === 'noKey' && (
          <>
            <p className="text-white">
              {linkAgent
                ? `The link names API wallet ${truncateAddress(linkAgent)}, but this browser has no key for this treasury.`
                : 'This browser has no trading key for this treasury yet.'}
            </p>
            {getKey}
          </>
        )}

        {!mismatch && status.status === 'pending' && (
          <PendingApproval
            network={network}
            treasury={treasury}
            record={record!}
            keyLine={keyLine}
          />
        )}

        {!mismatch && status.status === 'ready' && (
          <>
            <p className="text-white">
              {"We have this treasury's trading key. You're set to trade."}
            </p>
            <p className="text-sm">
              {status.validUntil === null
                ? 'The key has no set expiry.'
                : `The key is valid until ${formatDate(status.validUntil)}.`}
            </p>
            {keyLine}
            {/* The key is enough: no wallet needs to be connected. */}
            <Button className="w-fit" onClick={startTrading} data-testid="treasury-start">
              {'Trade for this treasury'}
            </Button>
          </>
        )}

        {!mismatch && status.status === 'expired' && (
          <>
            <p className="text-white">
              {`Your API wallet is past its expiry (${formatDate(status.validUntil)}). Hyperliquid may still accept it, so ask your co-signers to remove it in hl-tools, or enable trading again for a new key.`}
            </p>
            {keyLine}
            {record?.name && (
              <RemoveAgentLink network={network} treasury={treasury} agentName={record.name} />
            )}
            {getKey}
          </>
        )}

        {!mismatch && status.status === 'removed' && (
          <>
            <p className="text-white">
              {
                'Removed: this key was removed from the treasury or replaced by another key. Enable trading again in hl-tools for a new key.'
              }
            </p>
            {keyLine}
            {getKey}
          </>
        )}
      </Card>
      {/* Export only a key that can still trade: a removed or past-expiry key
          should not be spread to other browsers. */}
      {record && (status.status === 'pending' || status.status === 'ready') && (
        <ExportKey key={record.address} record={record} />
      )}
      {record && (
        <RemoveFromBrowser
          key={record.address}
          network={network}
          treasury={treasury}
          record={record}
          onRemove={removeKey}
        />
      )}
    </>
  )
}

/** hl-tools' "Enable trading" form, which makes the key. A plain sentence when hl-tools isn't configured. */
const EnableTradingLink = ({
  network,
  treasury
}: {
  network: HyperliquidNetwork
  treasury: Hex
}) => {
  const href = buildEnableTradingUrl({ hltoolsUrl: HLTOOLS_APP_URL, network, treasury })
  if (!href) {
    return (
      <p className="text-sm" data-testid="treasury-enable-trading-text">
        {
          'Enable trading for this treasury in hl-tools. It makes the key, and once your co-signers approve it, its link brings the key here.'
        }
      </p>
    )
  }
  return (
    <Button asChild>
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        data-testid="treasury-enable-trading"
      >
        {'Enable trading in hl-tools'}
        <IconExternalLink className="size-3" />
      </a>
    </Button>
  )
}

/** Forget the key here. It stays approved on Hyperliquid: revoking it is a removal in hl-tools. */
const RemoveFromBrowser = ({
  network,
  treasury,
  record,
  onRemove
}: {
  network: HyperliquidNetwork
  treasury: Hex
  record: TreasuryAgentRecord
  onRemove: () => void
}) => {
  const [confirming, setConfirming] = useState(false)
  return (
    <section
      className="bg-secondary rounded-md p-4 flex flex-col gap-2"
      data-testid="treasury-forget"
    >
      <h2 className="text-sm font-medium text-white">{'Remove from this browser'}</h2>
      <p className="text-xs">
        {
          "This doesn't revoke the key on Hyperliquid: it stays approved until it expires or is removed, which is a removal in hl-tools."
        }
      </p>
      {confirming ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="destructive"
            onClick={onRemove}
            data-testid="treasury-forget-confirm"
          >
            {'Yes, remove it'}
          </Button>
          <Button size="sm" variant="outline" onClick={() => setConfirming(false)}>
            {'Cancel'}
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            className="w-fit"
            onClick={() => setConfirming(true)}
            data-testid="treasury-forget-start"
          >
            {'Remove from this browser'}
          </Button>
          {record.name && (
            <RemoveAgentLink network={network} treasury={treasury} agentName={record.name} />
          )}
        </div>
      )}
    </section>
  )
}

const RemoveAgentLink = ({
  network,
  treasury,
  agentName
}: {
  network: HyperliquidNetwork
  treasury: Hex
  agentName: string
}) => {
  const href = buildRemoveAgentProposeUrl({
    hltoolsUrl: HLTOOLS_APP_URL,
    network,
    treasury,
    agentName
  })
  if (!href) return null
  return (
    <Button asChild variant="outline" className="w-fit">
      <a href={href} target="_blank" rel="noopener noreferrer" data-testid="treasury-remove">
        {'Remove in hl-tools'}
        <IconExternalLink className="size-3" />
      </a>
    </Button>
  )
}

/**
 * Not listed in extraAgents yet. A handed-over key was proposed in hl-tools
 * already, so only wait. A key made by an earlier AshDex (or imported) gets
 * the old approve prefill link.
 */
const PendingApproval = ({
  network,
  treasury,
  record,
  keyLine
}: {
  network: HyperliquidNetwork
  treasury: Hex
  record: TreasuryAgentRecord
  keyLine: ReactNode
}) => {
  if (record.source === 'hltools') {
    return (
      <>
        <p className="text-white">
          {"hl-tools handed over this key, but Hyperliquid doesn't list it yet."}
        </p>
        {keyLine}
        <p className="text-xs">{'This page checks again every 30 seconds.'}</p>
      </>
    )
  }
  const href = buildApproveAgentProposeUrl({
    hltoolsUrl: HLTOOLS_APP_URL,
    network,
    treasury,
    agentAddress: record.address,
    agentName: record.name
  })
  return (
    <>
      <p className="text-white">{'Waiting for the signers to approve it'}</p>
      {keyLine}
      {href ? (
        <Button asChild className="w-fit">
          <a href={href} target="_blank" rel="noopener noreferrer" data-testid="treasury-ask">
            {'Ask your co-signers in hl-tools'}
            <IconExternalLink className="size-3" />
          </a>
        </Button>
      ) : (
        <p className="text-xs">
          {
            'hl-tools is not configured (NEXT_PUBLIC_HLTOOLS_URL), so propose the approval there by hand.'
          }
        </p>
      )}
      <p className="text-xs">{'This page checks again every 30 seconds.'}</p>
    </>
  )
}

export default TreasurySetup
