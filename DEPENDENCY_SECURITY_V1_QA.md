# FlowHF dependency security V1

Candidate: `dependency-security-v1-20260922`

Status: source/lockfile candidate only. Not deployed and not production-cleared.

## Before

Fresh authorized `npm audit --json` reported **12 total** advisories: **8 high**, **4 moderate**, **0 critical**. The high chains were rooted in the direct development tooling `@cloudflare/vite-plugin`, `vinext`, and `wrangler`, reaching vulnerable `image-size`, `sharp`, `undici`, `ws`, `miniflare`, and one Wrangler `esbuild` copy.

## Fixed

- `@cloudflare/vite-plugin` `1.37.1` → `1.57.1`
- `wrangler` `4.92.0` → `4.136.1`
- `vinext` `1.0.0-beta.2` → `1.0.0-beta.11`
- Required compatible peers: `@cloudflare/workers-types` `5.20260922.1`, `@vitejs/plugin-rsc` `0.5.35`
- `drizzle-kit` `0.31.10` → current compatible `0.31.11`
- `miniflare` is now an exact direct dev dependency at `5.20260921.0-alpha` because the server-render regression intentionally executes the built Worker in its Cloudflare-compatible runtime.

All reviewed tool versions are exact pins. The resolved high-risk transitive versions are `sharp` 0.35.4, `undici` 7.29.0, `ws` 8.21.0, Wrangler `esbuild` 0.28.1, and no `image-size` package.

Vinext beta.11 emits a `cloudflare:workers` import in the built Worker, so direct Node ESM import is no longer a valid runtime test. The render regression was updated to load all built worker modules through Miniflare/workerd instead of weakening or mocking the production Worker boundary.

## After

- Full `npm audit --json`: **4 moderate**, **0 high**, **0 critical**.
- `npm audit --omit=dev --json`: **0 vulnerabilities** in production dependencies.
- Focused render/dependency contracts: **8/8 passed**.
- Final serialized `npm test`: typecheck passed, production build passed, **531/531 tests passed**, zero failures, cancellations, skips or todos.
- `git diff --check`: exit 0 with existing Windows LF/CRLF notices only.

An intermediate full gate failed 3 tests after the initial upgrade: the old Node-import render harness could not resolve `cloudflare:workers`, and two dependency guards correctly still expected the old tool versions/transitive Wrangler esbuild. Those failures were repaired and are not counted as a passing gate.

## Remaining blocker

The remaining four moderate audit entries are the development-only `drizzle-kit` → `@esbuild-kit/esm-loader` → `@esbuild-kit/core-utils` → `esbuild@0.18.20` chain. Current `drizzle-kit@0.31.11` still declares that legacy loader. npm advertises `drizzle-kit@0.18.1` as the only automatic fix, which is a semver-major functional downgrade relative to the current schema tooling and was deliberately not applied. The application production dependency audit is clean, but the repository-wide audit is not zero; deployment remains stopped pending an upstream Drizzle packaging fix, a separately validated tooling replacement, or an explicit risk decision.

No business logic, schema, account, database row, payment, secret, provider configuration, or deployment was changed.

## SHA-256 evidence

- `package.json` `5FA33448ECBA33FA5232FF108D69BE3D8EDE295DC5EF3DB0C22CF651834DA429`
- `package-lock.json` `149E0D4761D9A2BF92DA393CBAD1BB952A35EE03407356BCA7E7FF391105965B`
- `tests/rendered-html.test.mjs` `8CDE315611BC0F4870C00B88AED067BE19A8F351E27D35E0236A43EB0349A591`
- `tests/security-dependency-contracts.test.mjs` `DEEA52C2A4D606540EF3A53D3419FE19DC38A5EE307CFF8BB3CF39739EE67807`
