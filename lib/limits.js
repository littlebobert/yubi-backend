/// How much this deployment gives away, from its environment. Days are UTC days.
export function limits(env) {
  const number = (value, fallback) => (Number(value) > 0 ? Math.floor(Number(value)) : fallback);
  return {
    /// Requests a day for one install: the app and its keyboard share a token.
    perInstall: number(env.DAILY_LIMIT_PER_INSTALL, 100),
    /// Requests a day for everyone together.
    total: number(env.DAILY_LIMIT_TOTAL, 10_000),
    /// Installs that may register at all.
    maxInstalls: number(env.MAX_INSTALLS, 1_000),
  };
}

export function json(status, body) {
  return Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
}
