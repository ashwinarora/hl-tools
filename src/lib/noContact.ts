/**
 * No-contact mode: the one place the app learns about it.
 *
 * `NO_CONTACT=true` in the build environment gives the showcase deployment:
 * nothing it serves leads to the owner (his GitHub, Discord, X, the normal
 * domains of his sites, a way to write to him), and every page is noindex.
 * Unset, or any other value, is the normal site, which must not change. The
 * value is fixed at build time (`vite.config.ts`, from
 * `src/lib/noContactBuild.ts`), so anything gated on it is left out of the
 * browser's bundle and the server's output, not just hidden.
 *
 * Gate contact UI on `NO_CONTACT` (or on `SOCIAL`, which is null then) in
 * the JSX itself. See README "No-contact mode".
 */
declare const __NO_CONTACT__: boolean;

export const NO_CONTACT: boolean = __NO_CONTACT__;
