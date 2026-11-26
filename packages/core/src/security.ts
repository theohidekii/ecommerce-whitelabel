/**
 * Limite de requisições em memória. Cada loja é um processo só; com mais de uma
 * réplica, o limite vale por réplica.
 */
export function createRateLimiter({ maxKeys = 10_000, now = Date.now }: { maxKeys?: number; now?: () => number } = {}) {
  const windows = new Map<string, { count: number; resetAt: number }>();

  function allow(key: string, limit: number, windowMs: number) {
    const time = now();
    let window = windows.get(key);
    if (!window || time >= window.resetAt) {
      if (windows.size >= maxKeys) {
        for (const [other, value] of windows) if (time >= value.resetAt) windows.delete(other);
        // Ainda cheio: descarta a chave mais antiga.
        if (windows.size >= maxKeys) windows.delete(windows.keys().next().value!);
      }
      window = { count: 0, resetAt: time + windowMs };
      windows.set(key, window);
    }
    return ++window.count <= limit;
  }

  /** O limite já foi atingido? Não conta como tentativa. */
  const reached = (key: string, limit: number) => {
    const window = windows.get(key);
    return !!window && now() < window.resetAt && window.count >= limit;
  };

  return Object.assign(allow, { reached, size: () => windows.size });
}

/**
 * IP do visitante em `x-forwarded-for`. Cada proxy confiável acrescenta um
 * endereço no fim; o começo da lista vem do visitante e pode ser falso.
 */
export function clientIpFrom(headers: Headers, trustedProxies = 1): string | null {
  const chain = headers.get("x-forwarded-for")?.split(",") ?? [];
  const candidate = chain[chain.length - Math.max(1, trustedProxies)]?.trim();
  return candidate && /^(\d{1,3}(\.\d{1,3}){3}|[0-9a-fA-F:]{2,45})$/.test(candidate) ? candidate : null;
}
