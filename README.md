# yubi-backend

Yubi's free backend: a relay between Yubi and a chat model that [Tinfoil](https://tinfoil.sh) runs inside a hardware enclave. It started as a copy of karui-backend's private route.

Yubi checks the enclave's attestation itself and seals each request to the enclave's key, so this service passes on bytes it can't read. Its job is to keep the Tinfoil API key off the iPhone and to keep the free tier from being abused.

## What it does with a request

- Yubi posts a sealed translation or screenshot analysis here with its token.
- This service checks the token, counts the request against the daily limits, swaps the token for the Tinfoil key, and sends the bytes on to the Tinfoil router the app verified. Only Tinfoil's routers are accepted, so the key can't be sent anywhere else.
- The answer comes back as it arrives, so a streamed answer streams.
- What it can see: whose request it is, when, and how many bytes went each way. Not the text, the screenshot, the model asked, or the answer. Nothing of a request is stored or logged beyond the status, the install's or invite's ID, and the time taken.

Because the model and the length of the answer are sealed too, this service can't cap tokens. It caps requests and bytes (4 MB a request). Put a token limit on the Tinfoil key itself, and use a key that is Yubi's alone.

## What it stores

A small Redis store holds what the limits need:

- how many requests each install, and everyone together, made on each of the last two days;
- the IDs of the installs that registered (the start of a hash of each one's App Attest key);
- which challenges were used, for five minutes;
- each install's App Attest counter.

## Who can use it

**An iPhone running Yubi.** The app proves with Apple's [App Attest](https://developer.apple.com/documentation/devicecheck/establishing-your-app-s-integrity) that it is a real device running Yubi as its developer signed it:

1. `POST /api/challenge` answers `{ "challenge": "…" }`, good for five minutes and one use.
2. The app has App Attest attest a new key over that challenge and posts `{ keyId, attestation, challenge }` to `POST /api/register`.
3. This service checks the attestation against Apple's root certificate (`lib/attest.js`; it never calls Apple) and answers `{ "token": "…", "expires": 1799999999, "dailyLimit": 100 }`.

The token is signed with `TOKEN_SECRET` and lasts 90 days. App Attest doesn't run in a keyboard extension, so the app registers and shares the token with the keyboard through their shared Keychain group. Before it runs out, the app signs a fresh challenge with the same key and posts `{ challenge, assertion }` to `POST /api/renew`, with the token as its `Authorization`, for a new one. To cut an install off, add its ID to `REVOKED_INSTALLS` (comma-separated) and redeploy.

**Someone with an invite.** An invite code is signed with `INVITE_SECRET` and isn't counted against any limit. It is also how the simulator, which has no App Attest, gets in. Mint one:

```bash
INVITE_SECRET=… npm run invite -- "Sam"
```

It prints the invite's ID and a `yubi://cloud-invite?code=…` link. To revoke an invite, add its ID to `REVOKED_INVITES` and redeploy. `POST /api/invite` with an invite as its `Authorization` answers `{ "ok": true, "name": "…" }` when the invite works.

## Limits

| Setting | Default | What it limits |
|---|---|---|
| `DAILY_LIMIT_PER_INSTALL` | 100 | Requests a day for one install: the app and its keyboard |
| `DAILY_LIMIT_TOTAL` | 10000 | Requests a day for everyone together |
| `MAX_INSTALLS` | 1000 | Installs that may register at all |

Days are UTC days. If the store can't be reached, tokens get 503: nothing is asked of the model that couldn't be counted.

## Routes

- `GET /api/tinfoil/router-attestation` and `GET /api/tinfoil/.well-known/tinfoil-attestation` pass on Tinfoil's attestations, so the app talks only to this service. The app verifies them; nothing here is trusted for that.
- `POST /api/tinfoil/proxy/v1/chat/completions` takes `Authorization: Bearer <token or invite code>`, `X-Tinfoil-Enclave-Url` naming the router the app verified, and the sealed body.

This service's own refusals are `{ "error": "…" }`, repeated in a `Yubi-Error` header (with `Yubi-Resets` for the daily limits) for a client that only reads sealed bodies. Anything else is Tinfoil's reply, passed through.

- 401 `invalid` or `expired`, 403 `revoked`
- 400 `bad-request`, 413 `too-long`
- 429 `daily-limit` or `busy-today`, each with `"resets"`, the time the day turns over
- 504 `model-unavailable`
- 503 `not-configured` or `store-unavailable`

Registering and renewing add 401 `bad-challenge`, `attestation-failed` and `assertion-failed`, and 403 `full`.

## Deploying on Vercel

1. Import this repository as a Vercel project. No build step or framework is needed.
2. Add an Upstash Redis store to the project from the Vercel Marketplace. It sets the store's URL and token for you.
3. Set the environment variables from `.env.example`.
4. Keep function logs at the defaults; this service never logs what a request holds.

The chat route is given 60 seconds in `vercel.json`; a plan that allows less needs that lowered, along with `ANSWER_TIMEOUT` in `lib/tinfoil.js`.

## Development

```bash
npm test
```

To run it on your Mac for Yubi in the simulator:

```bash
TINFOIL_API_KEY=… npm run dev
```

It prints two links to open in a debug build of Yubi: one that points Yubi at `http://localhost:8787`, and an invite, since the simulator has no App Attest. Counts are kept in memory, and secrets that aren't set are made up for the run.

Node 20 or later. There are no dependencies. The attestation tests use made-up certificates under a made-up root (`test/fixtures/attest.json`, written by `scripts/make-attest-fixture.mjs`, which needs `openssl`).
