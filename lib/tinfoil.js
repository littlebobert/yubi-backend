/// Tinfoil runs open models inside enclaves. Yubi verifies the enclave itself and
/// seals each request to its key, so this service only passes bytes along: it adds
/// the Tinfoil API key and counts the request, and has no means to read the text, the
/// screenshot or the answer.

/// Where a client asks which router to use, and for that router's attestation.
export const ROUTER_ATTESTATION_URL = 'https://atc.tinfoil.sh/router-attestation';

/// The largest sealed request passed on. A screenshot goes up as a JPEG in base64,
/// so this is sized for one image, and stays under the 4.5 MB a Vercel function takes.
export const MAX_SEALED_BYTES = 4_000_000;

/// How long Tinfoil gets to send an attestation.
export const TIMEOUT = 10_000;

/// How long Tinfoil gets to answer a request, to the last byte of a streamed answer.
/// Under the function's own limit in vercel.json.
export const ANSWER_TIMEOUT = 55_000;

/// Only Tinfoil's own routers. The Tinfoil key, and a client's requests, must never
/// follow a host the client made up.
export function isTinfoilHost(host) {
  return /^(inference|router-\d+)\.tinfoil\.sh$/.test(host ?? '');
}

/// The origin of the router a client verified, from its `X-Tinfoil-Enclave-Url`
/// header. Null unless it's https to one of Tinfoil's routers.
export function enclaveOrigin(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  return url.protocol === 'https:' && isTinfoilHost(url.host) ? url.origin : null;
}

function relayHeaders(upstream, headerNames) {
  const headers = {
    'content-type': upstream.headers.get('content-type') ?? 'application/octet-stream',
    'cache-control': 'no-store',
  };
  for (const name of headerNames) {
    const value = upstream.headers.get(name);
    if (value) headers[name] = value;
  }
  return headers;
}

/// What a relay passes back from Tinfoil, read whole: the status, the bytes, and the
/// headers named. For the attestations, which are small.
export async function relayed(upstream, headerNames = []) {
  return new Response(await upstream.arrayBuffer(), { status: upstream.status, headers: relayHeaders(upstream, headerNames) });
}

/// The same, passed back as it arrives, so a streamed answer reaches the app chunk by
/// chunk rather than all at the end.
export function relayedStream(upstream, headerNames = []) {
  return new Response(upstream.body, { status: upstream.status, headers: relayHeaders(upstream, headerNames) });
}
