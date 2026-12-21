import { describe, it, expect } from 'vitest'
import { isNoContact, noContactBuildEnv, siteLinks } from './siteLinks'

describe('isNoContact', () => {
  it('is on only for the exact value "true"', () => {
    expect(isNoContact('true')).toBe(true)
  })

  it('is off when unset or set to anything else', () => {
    expect(isNoContact(undefined)).toBe(false)
    expect(isNoContact('')).toBe(false)
    expect(isNoContact('false')).toBe(false)
    expect(isNoContact('TRUE')).toBe(false)
    expect(isNoContact('1')).toBe(false)
    expect(isNoContact(' true ')).toBe(false)
  })
})

describe('noContactBuildEnv', () => {
  it('links to the normal hl-tools site and leaves the sibling URLs alone in normal mode', () => {
    expect(noContactBuildEnv(undefined)).toEqual({
      NEXT_PUBLIC_NO_CONTACT: 'false',
      NEXT_PUBLIC_HLTOOLS_PROMO_URL: 'https://hltools.tech',
      NEXT_PUBLIC_AUTHOR_URL: 'https://ashwinarora.com',
      NEXT_PUBLIC_SHARE_URL: 'https://ashdex.app',
      NEXT_PUBLIC_X_POST_URL: 'https://x.com/intent/post'
    })
    expect(noContactBuildEnv('false')).toEqual(noContactBuildEnv(undefined))
  })

  it('links to the showcase hl-tools site in no-contact mode', () => {
    const env = noContactBuildEnv('true')
    expect(env.NEXT_PUBLIC_NO_CONTACT).toBe('true')
    expect(env.NEXT_PUBLIC_HLTOOLS_PROMO_URL).toBe('https://showcase.hltools.tech')
    expect(env.NEXT_PUBLIC_HLTOOLS_URL).toBe('https://showcase.hltools.tech')
  })

  it('links the footer credit to the showcase portfolio in no-contact mode', () => {
    expect(noContactBuildEnv('true').NEXT_PUBLIC_AUTHOR_URL).toBe(
      'https://showcase.ashwinarora.com'
    )
  })

  it('names the showcase site on shared PnL cards in no-contact mode', () => {
    expect(noContactBuildEnv('true').NEXT_PUBLIC_SHARE_URL).toBe('https://showcase.ashdex.app')
  })

  it('leaves out Share on X in no-contact mode', () => {
    expect(noContactBuildEnv('true').NEXT_PUBLIC_X_POST_URL).toBe('')
  })

  it('leaves the treasury hl-tools URL to the environment in normal mode', () => {
    expect(noContactBuildEnv(undefined)).not.toHaveProperty('NEXT_PUBLIC_HLTOOLS_URL')
  })

  it('blanks the sibling deployment URLs in no-contact mode', () => {
    const env = noContactBuildEnv('true')
    expect(env.NEXT_PUBLIC_MAINNET_APP_URL).toBe('')
    expect(env.NEXT_PUBLIC_TESTNET_APP_URL).toBe('')
  })

  it('never hands a normal-site URL to a no-contact build', () => {
    const values = Object.values(noContactBuildEnv('true'))
    for (const { normal } of Object.values(siteLinks)) {
      expect(values).not.toContain(normal)
    }
  })
})

describe('siteLinks', () => {
  it('pairs every normal site with its showcase deployment', () => {
    for (const { normal, showcase } of Object.values(siteLinks)) {
      expect(showcase).toBe(normal.replace('https://', 'https://showcase.'))
    }
  })
})
