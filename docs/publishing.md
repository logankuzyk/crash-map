# Publishing

The site is static files on [Cloudflare Workers](https://developers.cloudflare.com/workers/static-assets/) at `crashes.logankuzyk.com`, with no Worker code. The background map is one file in [R2](https://developers.cloudflare.com/r2/) at `tiles.logankuzyk.com`, which browsers read a few ranges at a time.

Only Logan publishes. Merging into `main` changes nothing on the live site, because the crash data isn't in git: it is built into the site on the Mac.

| File                                            | What it holds                                                                |
| ----------------------------------------------- | ---------------------------------------------------------------------------- |
| [publishing.json](../publishing.json)           | The site's address, the map's address and the R2 bucket. None of it secret   |
| [cloudflare.config.ts](../cloudflare.config.ts) | The host's setup: the custom domain, `/about` and the 404 page               |
| [site/headers.ts](../site/headers.ts)           | The caching and security headers, written into each build as `dist/_headers` |

## Releases

A release is a version tag on `main`, such as `v1.2.0`, with notes on GitHub listing what changed. Merging and drafting publish nothing: you decide when a release goes out.

1. Merge into `main`, once or several times.
2. [Draft the release](#draft-a-release).
3. Read the draft under [Releases](https://github.com/logankuzyk/crash-map/releases), edit it if you like, and press **Publish release**. That makes the tag. It doesn't change the site.
4. [Publish the site](#publish-the-site).

### Draft a release

With [`gh`](https://cli.github.com) logged in:

```bash
npm run draft-release -- --dry-run
npm run draft-release
```

It reads `main` and the tags from GitHub, whatever is checked out. It shows the version and the notes, asks, and saves a draft. A draft makes no tag.

The version follows the last one, going by the [Conventional Commits](https://www.conventionalcommits.org) titles since then: a `!`, as in `feat!:`, raises the first number, a `feat` the second, and anything else the third. The notes list each PR merged into `main`, and under a phase, the PRs merged into the phase.

It stops if a draft is already waiting. Publish that one, or delete it on GitHub and draft again. To release an earlier commit of `main`, name it: `npm run draft-release -- <commit>`.

### The first release

Once. The site that is live was published from `5d5e314`, before there were versions:

```bash
npm run draft-release -- 5d5e314
```

Publish that draft on GitHub to make `v1.0.0`. There is nothing to publish to the site: Cloudflare's record of what is live has no version, only its message, which starts with `5d5e314`.

## Publish the site

After `npm ci`, with the data [built](site-data.md), on a clean, up to date `main` whose newest commit is released:

```bash
npm run publish-site
```

It stops unless the checkout is clean, the commit has a release, the data is in the shared folder and was built with the standout facts, and the background map is uploaded and readable by the site. Then it builds, lists the files, says which version, commit, Edition, data folder and map address it is about to publish, and asks. Only `y` or `yes` publishes. Cloudflare records the version as the Worker version's tag, and the version and commit as its message.

If `main` has moved on since the release you want, publish from its tag. This works for releases made since `npm run draft-release` was added ([older ones](#go-back)):

```bash
git fetch --tags
git switch --detach v1.1.0
npm ci
npm run publish-site
git switch main
```

A new Edition needs no new release unless code changed with it: publishing the same release again builds it with the new data.

It uploads the built `dist/` with a pinned `npx cf`, [Cloudflare's CLI](https://developers.cloudflare.com/cf/), so nothing is installed in the repo. Log in once with `npx cf@1.4.0 auth login`. `v1.1.0` publishes with Wrangler instead, which has its own login: `npx wrangler@4.177.0 login`. To move to a newer `cf`, change `CF` in [scripts/publish-site.ts](../scripts/publish-site.ts) and the commands on this page.

## Upload a new background map

After `uv run build-background-map`, with the [keys](#keys) in your shell:

```bash
npm run upload-map -- --dry-run
npm run upload-map
```

The file is uploaded as `bc-<build date>.pmtiles`, so a new map never meets an old cached one. If a file of that name is already there, it uploads nothing, and stops if the sizes differ. Then set `backgroundMapUrl` in `publishing.json` to the address it prints, merge that into `main`, [release it](#releases) and publish. Upload first: the site must never point at a file that isn't there.

Leave old maps in the bucket while you might still [go back](#go-back) to a version that reads them. Each is about 370 MB of the free 10 GB.

### Keys

In the dashboard, under R2, [make an API token](https://developers.cloudflare.com/r2/api/tokens/) with **Object Read & Write** on the `crash-map` bucket only. A key with only **Object Read** passes the first check, then the upload fails with `AccessDenied`. The command reads three variables. In fish, this keeps the secret out of your history:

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
- [ ] Node 22.19 or later, `uv` and `rclone` are installed, and the data and background map are built.
- [ ] Log in, which opens a browser: `npx cf@1.4.0 auth login`.

### The background map

- [ ] Add R2 to the account in the dashboard. It asks for [billing details](https://developers.cloudflare.com/r2/get-started/) even to use the free amount.
- [ ] Make the bucket: `npx cf@1.4.0 r2 buckets create --name crash-map`.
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
- [ ] Leave [Bot Fight Mode](https://developers.cloudflare.com/bots/get-started/bot-fight-mode/) on for `logankuzyk.com`, as Logan chose on 2026-12-26. It sets a cookie, so About makes no claim that the site sets none. Expect one script in the console that Cloudflare adds and the site's policy blocks.
- [ ] Make the [keys](#keys) and [upload the map](#upload-a-new-background-map).
- [ ] Ask for a range without an origin, as a crawler would, then twice as the site would:

```bash
curl -s -D - -o /dev/null -H 'Range: bytes=0-16383' https://tiles.logankuzyk.com/bc-20261224.pmtiles
curl -s -D - -o /dev/null -H 'Origin: https://crashes.logankuzyk.com' -H 'Range: bytes=0-16383' https://tiles.logankuzyk.com/bc-20261224.pmtiles
```

Expect `206`, `access-control-allow-origin: https://crashes.logankuzyk.com` and `content-range` every time, and by the last try `cf-cache-status: HIT`. If you change the CORS policy later, [purge the cache](https://developers.cloudflare.com/cache/how-to/purge-cache/) for `tiles.logankuzyk.com`.

### The site

- [ ] With the work merged into `main` and [released](#releases): `git switch main && git pull && npm ci && npm run publish-site`. The first publish makes the DNS record and certificate for `crashes.logankuzyk.com`, which can take a few minutes.
- [ ] Open the site on a computer and a phone, with the browser's console open. The map, the lights and search work.
- [ ] Check in a real browser that the background map shows. Watch for requests to `tiles.logankuzyk.com` answered with `cf-mitigated: challenge`. A page can't answer a challenge meant for its map, so the background map wouldn't show, and Bot Fight Mode would have to be off.
- [ ] `/about` and `/about.html` both show About, and a made-up address shows "Page not found".
- [ ] `curl -sI https://crashes.logankuzyk.com/` shows `content-security-policy`, and `cache-control: public, max-age=0, must-revalidate`.

Cloudflare adds its [Web Analytics](https://developers.cloudflare.com/web-analytics/get-started/) counter to the published pages by itself, through the automatic setup for all of `logankuzyk.com`. Nothing in this repo loads it, but the site's policy has to allow it, and About says visits are counted. It leaves out the filters and position, but counts choosing a filter as another page view. If you turn the automatic setup off, take the line off About too.

## Go back

Find the version to go back to. Each has an `id`, and the release is in its annotations as `workers/tag`:

```bash
npx cf@1.4.0 workers versions list --worker crash-map
```

Then send all visitors to it, with its ID in place of `<version ID>`. Add `--dry-run` to see the request first, because this doesn't ask:

```bash
npx cf@1.4.0 workers deployments create --worker crash-map --strategy percentage --versions '[{"version_id":"<version ID>","percentage":100}]'
```

`versions list` shows 10 at a time; add `--page 2` for more. The dashboard shows them too, under Workers & Pages, `crash-map`, Deployments. Cloudflare can [roll back](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/) to the 100 most recent versions. `v1.0.0` has no tag there: look for the message that starts with `5d5e314`.

A version keeps its own data and map address, so it works as long as its map file is still in the bucket.

If Cloudflare no longer has it, [publish from the release's tag](#publish-the-site). That builds the old code with the data as it is now, which it may not be able to read. It can't be done for `v1.0.0`, or for any release made before `npm run draft-release` was in `main`: their `publish-site` only publishes the tip of `main`, and records no version. For one of those, use Cloudflare's rollback, or revert the changes since it on `main` and release that.

A rollback lasts until the next publish. To fix it for good, revert the change, merge it into `main`, release it and publish.
