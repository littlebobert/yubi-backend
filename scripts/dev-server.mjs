#!/usr/bin/env node
// Runs this service on your Mac, for Yubi in the simulator:
//   TINFOIL_API_KEY=… npm run dev
// then, in a debug build of Yubi, open yubi://cloud-dev?base=http://localhost:8787 and
// the invite link this prints (the simulator has no App Attest).
//
// Counts are kept in memory unless a store is set up. Secrets that aren't set are
// made up for the run, so its tokens and invites end with it. `.env`, if there is
// one, is read first.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { POST as challenge } from '../api/challenge.js';
import { POST as invite } from '../api/invite.js';
import { POST as register } from '../api/register.js';
import { POST as renew } from '../api/renew.js';
import { GET as attestation } from '../api/tinfoil/attestation.js';
import { POST as chat } from '../api/tinfoil/proxy/v1/chat/completions.js';
import { GET as routerAttestation } from '../api/tinfoil/router-attestation.js';
import { mintInvite } from '../lib/invites.js';
import { memoryStore, storeFrom } from '../lib/store.js';

const envFile = new URL('../.env', import.meta.url);
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split('\n')) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (match && process.env[match[1]] === undefined) process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2');
  }
}
const env = process.env;
env.TOKEN_SECRET ||= randomBytes(32).toString('base64url');
env.INVITE_SECRET ||= randomBytes(32).toString('base64url');
const store = storeFrom(env) ?? memoryStore();
const port = Number(env.PORT) || 8787;

const routes = {
  'POST /api/challenge': challenge,
  'POST /api/register': register,
  'POST /api/renew': renew,
  'POST /api/invite': invite,
  'GET /api/tinfoil/router-attestation': routerAttestation,
  // vercel.json rewrites this one in production.
  'GET /api/tinfoil/.well-known/tinfoil-attestation': attestation,
  'POST /api/tinfoil/proxy/v1/chat/completions': chat,
};

createServer(async (incoming, outgoing) => {
  const url = new URL(incoming.url, `http://${incoming.headers.host}`);
  const handler = routes[`${incoming.method} ${url.pathname}`];
  if (!handler) {
    outgoing.writeHead(404).end();
    return;
  }
  try {
    const hasBody = incoming.method !== 'GET' && incoming.method !== 'HEAD';
    const request = new Request(url, {
      method: incoming.method,
      headers: incoming.headers,
      body: hasBody ? Readable.toWeb(incoming) : undefined,
      duplex: hasBody ? 'half' : undefined,
    });
    const response = await handler(request, { env, store });
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    if (response.body) Readable.fromWeb(response.body).pipe(outgoing);
    else outgoing.end();
  } catch (error) {
    console.error(error);
    if (!outgoing.headersSent) outgoing.writeHead(500);
    outgoing.end();
  }
}).listen(port, () => {
  const { code } = mintInvite({ name: 'dev', secret: env.INVITE_SECRET });
  console.log(`yubi-backend on http://localhost:${port}${env.TINFOIL_API_KEY ? '' : ' (no TINFOIL_API_KEY: requests answer 503)'}`);
  console.log(`Point Yubi here: yubi://cloud-dev?base=${encodeURIComponent(`http://localhost:${port}`)}`);
  console.log(`Invite:          yubi://cloud-invite?code=${encodeURIComponent(code)}`);
});
