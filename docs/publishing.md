# Publishing

The site is static files on [Cloudflare Workers](https://developers.cloudflare.com/workers/static-assets/) at `crashes.logankuzyk.com`, with no Worker code. The background map is one file in [R2](https://developers.cloudflare.com/r2/) at `tiles.logankuzyk.com`, which browsers read a few ranges at a time.

Only Logan publishes. Merging into `main` changes nothing on the live site, because the crash data isn't in git: it is built into the site on the Mac.

| File                                  | What it holds                                                                |
| ------------------------------------- | ---------------------------------------------------------------------------- |
| [publishing.json](../publishing.json) | The site's address, the map's address and the R2 bucket. None of it secret   |
| [wrangler.jsonc](../wrangler.jsonc)   | The host's setup: the folder, the custom domain, `/about` and the 404 page   |
| [site/headers.ts](../site/headers.ts) | The caching and security headers, written into each build as `dist/_headers` |

## Publish the site

On a clean, up to date `main`, after `npm ci`, with the data [built](site-data.md):

```bash
npm run publish-site
```

It stops unless `main` is checked out, clean and the same as `origin/main`, the data is in the shared folder, and the background map is uploaded and readable by the site. Then it builds, lists the files, says which commit, Edition, data folder and map address it is about to publish, and asks. Only `y` or `yes` publishes.

It runs a pinned `npx wrangler`, so nothing is installed in the repo. To move to a newer one, change `WRANGLER` in [scripts/publish-site.ts](../scripts/publish-site.ts) and the commands on this page.

## Upload a new background map

After `uv run build-background-map`, with the [keys](#keys) in your shell:

```bash
npm run upload-map -- --dry-run
npm run upload-map
```

The file is uploaded as `bc-<build date>.pmtiles`, so a new map never meets an old cached one. If a file of that name is already there, it uploads nothing, and stops if the sizes differ. Then set `backgroundMapUrl` in `publishing.json` to the address it prints, merge that into `main`, and publish. Upload first: the site must never point at a file that isn't there.

Leave old maps in the bucket while you might still [go back](#go-back) to a version that reads them. Each is about 370 MB of the free 10 GB.

### Keys

In the dashboard, under R2, [make an API token](https://developers.cloudflare.com/r2/api/tokens/) with **Object Read & Write** on the `crash-map` bucket only. The command reads three variables. In fish, this keeps the secret out of your history:

```fish
set -gx R2_ACCOUNT_ID <account ID>
set -gx R2_ACCESS_KEY_ID <access key ID>
read -sgx R2_SECRET_ACCESS_KEY
```

Keep them in a password manager, never in the repo.

## Launch

Once, in this order. Cloudflare's dashboard moves things around, so follow the linked page if a step doesn't match.

### Before

- [ ] `logankuzyk.com` is an active zone on the Cloudflare account, and neither `crashes` nor `tiles` has a DNS record yet. A [custom domain](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/) can't take over an existing `CNAME`.
- [ ] Node 22.18 or later, `uv` and `rclone` are installed, and the data and background map are built.
- [ ] Log in, which opens a browser: `npx wrangler@4.177.0 login`.

### The background map

- [ ] Add R2 to the account in the dashboard. It asks for [billing details](https://developers.cloudflare.com/r2/get-started/) even to use the free amount.
- [ ] Make the bucket: `npx wrangler@4.177.0 r2 bucket create crash-map`.
- [ ] In the bucket's settings, [connect the custom domain](https://developers.cloudflare.com/r2/buckets/public-buckets/#connect-a-bucket-to-a-custom-domain) `tiles.logankuzyk.com`, and leave the `r2.dev` address off.
- [ ] In the same settings, add this [CORS policy](https://developers.cloudflare.com/r2/buckets/cors/). It lets the site, and no other website, read the file a range at a time:

```json
[
  {
    "AllowedOrigins": ["https://crashes.logankuzyk.com"],
    "AllowedMethods": ["GET", "HEAD"],
    "AllowedHeaders": ["range"],
    "ExposeHeaders": ["etag", "content-range"],
    "MaxAgeSeconds": 86400
  }
]
```

- [ ] Add a [Cache Rule](https://developers.cloudflare.com/cache/how-to/cache-rules/create-dashboard/) for the zone, matching `(http.host eq "tiles.logankuzyk.com" and ends_with(http.request.uri.path, ".pmtiles"))`. Choose **Eligible for cache**, and turn on [**Origin Range Requests**](https://developers.cloudflare.com/cache/how-to/cache-rules/settings/#origin-range-requests). Leave the TTLs following the file's own `Cache-Control`, which the upload sets to a year.
- [ ] Add a [response header rule](https://developers.cloudflare.com/rules/transform/response-header-modification/) for `http.host eq "tiles.logankuzyk.com"` that **sets** `Access-Control-Allow-Origin` to `https://crashes.logankuzyk.com`. R2 only adds that header when a request names its origin, so without this rule a crawler could leave a copy in the cache that every browser then refuses, and nobody would see the map.
- [ ] Under Caching, [turn on Tiered Cache](https://developers.cloudflare.com/cache/how-to/tiered-cache/#enable-tiered-cache) with the **Smart** topology.
- [ ] Check [Bot Fight Mode](https://developers.cloudflare.com/bots/get-started/bot-fight-mode/) (Security, Settings, Bot traffic). It is one switch for all of `logankuzyk.com`, and it sets a cookie. The About page doesn't say "This site sets no cookies." yet: that is added with the visitor counter, and only if this is off. If you leave it on, expect one blocked script in the browser's console, which Cloudflare adds and the site's policy refuses. Watch too for requests to `tiles.logankuzyk.com` answered with `cf-mitigated: challenge`: a page can't answer a challenge meant for its map, so the background map wouldn't show and the switch has to be off.
- [ ] Make the [keys](#keys) and [upload the map](#upload-a-new-background-map).
- [ ] Ask for a range without an origin, as a crawler would, then twice as the site would:

```bash
curl -s -D - -o /dev/null -H 'Range: bytes=0-16383' https://tiles.logankuzyk.com/bc-20261224.pmtiles
curl -s -D - -o /dev/null -H 'Origin: https://crashes.logankuzyk.com' -H 'Range: bytes=0-16383' https://tiles.logankuzyk.com/bc-20261224.pmtiles
```

Expect `206`, `access-control-allow-origin: https://crashes.logankuzyk.com` and `content-range` every time, and by the last try `cf-cache-status: HIT`. If you change the CORS policy later, [purge the cache](https://developers.cloudflare.com/cache/how-to/purge-cache/) for `tiles.logankuzyk.com`.

### The site

- [ ] With the work merged into `main`: `git switch main && git pull && npm ci && npm run publish-site`. The first publish makes the DNS record and certificate for `crashes.logankuzyk.com`, which can take a few minutes.
- [ ] Open the site on a computer and a phone, with the browser's console open. The map, the lights and search work, and nothing is blocked.
- [ ] `/about` and `/about.html` both show About, and a made-up address shows "Page not found".
- [ ] `curl -sI https://crashes.logankuzyk.com/` shows `content-security-policy`, and `cache-control: public, max-age=0, must-revalidate`.

Visitor counts come later. The policy already allows [Cloudflare Web Analytics](https://developers.cloudflare.com/web-analytics/get-started/); choose to install the snippet yourself, so it isn't added to your other sites.

## Go back

To put the last version of the site back:

```bash
npx wrangler@4.177.0 rollback
```

It asks which [version](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/) and lists each one's commit. The dashboard does the same under Workers & Pages, `crash-map`, Deployments. A version keeps its own data and map address, so it works as long as its map file is still in the bucket.

A rollback lasts until the next publish. To fix it for good, revert the change, merge it into `main` and publish.
