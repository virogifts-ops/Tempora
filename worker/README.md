# Tempora push notifications (Cloudflare)

This Worker is the server side for iPhone Home Screen web push. GitHub Pages continues to host the app.

## Before deployment
1. Create a Cloudflare D1 database named `tempora-push`.
2. Replace `database_id` in `wrangler.toml` with its ID.
3. From this folder run `npm install`.
4. Generate a VAPID pair once with Node:
   `node --input-type=module -e "import { generateVapidKeys } from '@mmmike/web-push/vapid'; console.log(JSON.stringify(await generateVapidKeys(), null, 2))"`
5. Apply the migration: `npx wrangler d1 migrations apply tempora-push --remote`
6. Add Worker secrets:
   - `npx wrangler secret put VAPID_PRIVATE_KEY` (privateKey from step 4)
   - `npx wrangler secret put VAPID_SUBJECT` (a contact URI, e.g. mailto:you@example.com)
   Set the public key as a Worker variable named `VAPID_PUBLIC_KEY`.
7. Set `ALLOWED_ORIGIN` to `https://virogifts-ops.github.io`.
8. Deploy with `npm run deploy`, then copy the deployed Worker URL into `docs/push.js` as `API_BASE`.

The Cron Trigger checks every minute. This is best-effort delivery, not a guaranteed exact-second alarm: the phone, network and push service can delay delivery.

## Security
- Each installation gets a random device ID and bearer token. The database stores only the SHA-256 token hash.
- Push subscription endpoints are treated as secrets and are never returned by the API.
- Only the GitHub Pages origin is allowed by CORS.
- The private VAPID key must never be committed to Git.
