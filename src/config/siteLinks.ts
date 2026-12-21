/**
 * Every link to another of my sites, with both deployments' URLs committed.
 *
 * `next.config.ts` picks one column from `NO_CONTACT` and injects only that one into the
 * build, so the other column never reaches the bundle. Nothing in the app may import this
 * file: read the selected values from `src/config/noContact.ts` instead.
 * See README "No-contact mode".
 */
export const siteLinks = {
  /**
   * Faucet dialog promo (`HlToolsPromo`). In no-contact mode the showcase URL also replaces
   * `NEXT_PUBLIC_HLTOOLS_URL` (treasury links, `src/utils/constants.ts`).
   */
  hlTools: { normal: 'https://hltools.tech', showcase: 'https://showcase.hltools.tech' },
  /** Footer credit "Built with ♥ by Ashwin Arora" (`FooterCompact`). */
  author: { normal: 'https://ashwinarora.com', showcase: 'https://showcase.ashwinarora.com' }
} as const

/** `NO_CONTACT=true` is no-contact mode. Unset, or any other value, is the normal site. */
export const isNoContact = (value: string | undefined): boolean => value === 'true'

/**
 * The `env` block for `next.config.ts`, derived from the `NO_CONTACT` variable alone.
 *
 * Next inlines these into client and server code at build time and they take precedence
 * over the same names in the environment. That matters for the sibling-deployment URLs
 * behind the header network switch and for `NEXT_PUBLIC_HLTOOLS_URL` (treasury links): a
 * no-contact environment is created by copying the production variables, and those URLs are
 * normal-mode sites, so they are blanked or pointed at the showcase site here rather than
 * trusted to be unset. Normal mode does not set them, so the deployment's own values apply.
 */
export const noContactBuildEnv = (value: string | undefined): Record<string, string> => {
  if (!isNoContact(value)) {
    return {
      NEXT_PUBLIC_NO_CONTACT: 'false',
      NEXT_PUBLIC_HLTOOLS_PROMO_URL: siteLinks.hlTools.normal,
      NEXT_PUBLIC_AUTHOR_URL: siteLinks.author.normal
    }
  }

  return {
    NEXT_PUBLIC_NO_CONTACT: 'true',
    NEXT_PUBLIC_HLTOOLS_PROMO_URL: siteLinks.hlTools.showcase,
    NEXT_PUBLIC_AUTHOR_URL: siteLinks.author.showcase,
    // Treasury links and the handoff target: production's value (hltools.tech) is copied in.
    NEXT_PUBLIC_HLTOOLS_URL: siteLinks.hlTools.showcase,
    NEXT_PUBLIC_MAINNET_APP_URL: '',
    NEXT_PUBLIC_TESTNET_APP_URL: ''
  }
}
