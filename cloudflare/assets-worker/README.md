# assets: Umami through a first-party Worker

Ad blockers block `cloud.umami.is`, so visits from browsers that use one were never counted. This
Cloudflare Worker serves the Umami tracker and forwards its events from
`https://static.sha-hin.dev` (also reachable at `https://assets.sha-hin.workers.dev`), which blockers
do not know.

| Path | What it does |
| --- | --- |
| `GET /a.js` | Umami's `script.js`, with its event path `/api/send` renamed to `/e`, cached for an hour |
| `POST /e` | Forwards the event to `https://gateway.umami.is/api/send` with the visitor's IP, user agent, browser headers and Cloudflare's country and city |

Only pages on `https://sha-hin.dev` (and the old `https://sha-hin.github.io`) may send events through it
(CORS).

Every site loads it with:

```html
<script defer src="https://static.sha-hin.dev/a.js"
  data-host-url="https://static.sha-hin.dev"
  data-website-id="37b7903a-c779-475f-b20f-18fe98cd4d70" data-domains="sha-hin.dev,sha-hin.github.io"></script>
```

Used by this portfolio (`index.html`) and by the `build/build.mjs` of `go-playbook`, `rust-playbook`
and `pattern-playbook`.

## Deploy

The live copy runs in the Cloudflare account of mohamedalishahin@gmail.com, as the Worker `assets`, with the
custom domain `static.sha-hin.dev` (listed in `wrangler.jsonc`) and the `sha-hin.workers.dev` subdomain. To deploy this folder again:

```bash
cd cloudflare/assets-worker
npx wrangler login
npx wrangler deploy
```

## What the logs say

Observability is on (Workers & Pages → assets → Logs in the dashboard).

- `umami ignored a visit: <user agent>`: Umami answered `{"beep":"boop"}`, its reply to traffic it
  treats as a bot. Automated browsers land here. A normal Chrome, Safari or Firefox user agent here
  would mean real readers are being dropped.
- `umami script: "/api/send" not found, not rewriting`: Umami changed its tracker. The Worker then
  serves nothing rather than a tracker that sends events to the blocked address, so visits stop
  until the rename in `script()` is updated.
- `umami send: <status>`: Umami refused an event, or could not be reached.
