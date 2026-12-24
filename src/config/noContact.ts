/**
 * No-contact mode: the one place the app learns about it.
 *
 * `NO_CONTACT=true` in the build environment produces a deployment that gives a visitor no
 * way to reach me and no link to any of my normal sites. Unset, or any other value, is the
 * normal site. `next.config.ts` turns that one variable into the values below at build
 * time, so anything gated on `NO_CONTACT` is removed from the output rather than hidden.
 *
 * Gate contact UI with `NO_CONTACT` and take links to my other sites from here. Never
 * hard-code either elsewhere. See README "No-contact mode".
 */
export const NO_CONTACT = process.env.NEXT_PUBLIC_NO_CONTACT === 'true'

/** hl-tools, on the deployment that matches this one (see `siteLinks.ts`). */
export const HLTOOLS_URL = process.env.NEXT_PUBLIC_HLTOOLS_PROMO_URL as string

/** My site, for the footer credit, on the deployment that matches this one. */
export const AUTHOR_URL = process.env.NEXT_PUBLIC_AUTHOR_URL as string

/** This site's public address for shared posts and the Share PnL card: ashdex.app, or fiverr.ashdex.app. */
export const SHARE_URL = process.env.NEXT_PUBLIC_SHARE_URL as string

/** X's compose page for "Share on X", or '' in no-contact mode, where the button is not shown. */
export const X_POST_URL = process.env.NEXT_PUBLIC_X_POST_URL as string
