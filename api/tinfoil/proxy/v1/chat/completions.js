import { relaySealed } from '../../../../../lib/sealed.js';

/// POST /api/tinfoil/proxy/v1/chat/completions with `Authorization: Bearer <token or
/// invite code>`, `X-Tinfoil-Enclave-Url` naming the Tinfoil router the app verified,
/// and a body the app sealed to that router's key: one translation or one screenshot
/// analysis, asked of a chat model in Tinfoil's enclave. Each counts once against the
/// day's allowance. See relaySealed for what this service sees and counts.
export function POST(request, deps) {
  return relaySealed(request, '/v1/chat/completions', 'tinfoil-chat', deps);
}
