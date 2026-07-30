/**
 * Fixed infrastructure parameters (root CLAUDE.md, "No magic values").
 *
 * Environment-specific values do NOT belong here — those come from `.env` via
 * `config.ts`. These are decisions that hold across every environment.
 */
import { Duration } from 'aws-cdk-lib';

/** The object CloudFront serves for a request to a directory path. */
export const ROOT_OBJECT = 'index.html';

/**
 * Cache lifetimes (infra/spec.md §6).
 *
 * Caching is governed entirely by each object's `Cache-Control` header, set by
 * the publishing workflow when it uploads. These three bounds are what let the
 * origin decide:
 *
 * - `MIN` and `DEFAULT` of zero mean an object arriving with no `Cache-Control`
 *   is revalidated on every request. Forgetting a header therefore degrades to
 *   "slower", never to "the site is stale and nobody knows why".
 * - `MAX` of a year is the ceiling a fingerprinted asset can ask for. It cannot
 *   go stale by definition — a changed file has a different name.
 *
 * The alternative, path-pattern cache behaviours (`*.html`, `/_astro/*`), would
 * encode the frontend's build layout into this subproject and break the
 * boundary in infra/spec.md §7.
 */
export const CACHE_MIN_TTL = Duration.seconds(0);
export const CACHE_DEFAULT_TTL = Duration.seconds(0);
export const CACHE_MAX_TTL = Duration.days(365);
