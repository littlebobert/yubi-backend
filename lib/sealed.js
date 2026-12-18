import { authorize, spend } from './auth.js';
import { storeFrom } from './store.js';
import { ANSWER_TIMEOUT, enclaveOrigin, MAX_SEALED_BYTES, relayedStream } from './tinfoil.js';

/// Passes one request the app sealed to a Tinfoil router on to that router's `path`.
///
/// The credential is checked and the request counted against the install's day and
/// everyone's. Then the install's credential is swapped for the Tinfoil key and the
/// bytes go on as they came; the answer comes back as it arrives, so a streamed one
/// streams. This service can't read either: it sees their sizes, the time, and whose
/// they are. Refusals of its own also carry `Yubi-Error` (and `Yubi-Resets`), for a
/// client that only reads sealed bodies. `label` names the route in the log line.
export async function relaySealed(request, path, label, {
  env = process.env, fetch = globalThis.fetch, store = storeFrom(env, fetch), now = new Date(),
} = {}) {
  const started = Date.now();
  const log = (status, who) => console.log(`${label} ${status} ${who} ${Date.now() - started}ms`);
  const refuse = (status, body, who) => {
    log(status, who);
    const headers = { 'cache-control': 'no-store', 'yubi-error': body.error };
    if (body.resets) headers['yubi-resets'] = body.resets;
    return Response.json(body, { status, headers });
  };

  const asker = authorize(request, { env, now });
  const { who } = asker;
  if (asker.error) return refuse(asker.status, { error: asker.error }, who);
  if (!env.TINFOIL_API_KEY) return refuse(503, { error: 'not-configured' }, who);

  const origin = enclaveOrigin(request.headers.get('x-tinfoil-enclave-url'));
  if (!origin) return refuse(400, { error: 'bad-request' }, who);
  if (Number(request.headers.get('content-length')) > MAX_SEALED_BYTES) return refuse(413, { error: 'too-long' }, who);
  let body;
  try {
    body = await request.arrayBuffer();
  } catch {
    return refuse(400, { error: 'bad-request' }, who);
  }
  if (body.byteLength === 0) return refuse(400, { error: 'bad-request' }, who);
  if (body.byteLength > MAX_SEALED_BYTES) return refuse(413, { error: 'too-long' }, who);

  if (asker.install) {
    const refusal = await spend(asker.install, { env, store, now });
    if (refusal) return refuse(refusal.status, refusal.body, who);
  }

  const headers = { authorization: `Bearer ${env.TINFOIL_API_KEY}` };
  for (const name of ['content-type', 'accept', 'ehbp-encapsulated-key']) {
    const value = request.headers.get(name);
    if (value) headers[name] = value;
  }
  let upstream;
  try {
    upstream = await fetch(`${origin}${path}`, { method: 'POST', headers, body, signal: AbortSignal.timeout(ANSWER_TIMEOUT) });
  } catch {
    return refuse(504, { error: 'model-unavailable' }, who);
  }
  log(upstream.status, who);
  return relayedStream(upstream, ['ehbp-response-nonce']);
}
