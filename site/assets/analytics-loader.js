// Parser-blocking: run before the automatically injected Cloudflare beacon.
// Only opted-out browsers receive the extra policy. Do not add it for visitors.
(() => {
  try {
    if (localStorage.getItem('game-arcade:analytics-excluded') !== '1') return;
    const policy = document.createElement('meta');
    policy.httpEquiv = 'Content-Security-Policy';
    // Existing games use only same-origin, inline, or local generated scripts.
    // A separate policy does not weaken any existing CSP.
    policy.content = "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob: data:";
    document.head.appendChild(policy);
  } catch {
    // Storage denied: keep the normal visitor experience and measurement.
  }
})();
