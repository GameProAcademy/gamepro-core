/**
 * Cliente mínimo da API da Stripe (HTTPS + form-encoding), sem SDK. Só o que o Core usa; a interface
 * `StripeApi` permite substituir por um dublê nos testes. A chave fica só no servidor (nunca no frontend).
 */
export const STRIPE_API_VERSION = '2024-06-20';

export type StripeObject = Record<string, unknown>;
export interface StripeList<T = StripeObject> {
  data: T[];
  has_more: boolean;
}
export type Params = Record<string, unknown>;

export interface StripeApi {
  readonly livemode: boolean;
  get(path: string, params?: Params): Promise<StripeObject>;
  post(path: string, params: Params, idempotencyKey?: string): Promise<StripeObject>;
  del(path: string): Promise<StripeObject>;
}

export class StripeError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | undefined,
    message: string,
  ) {
    super(message);
  }
}

/** Codifica objetos/arrays no formato `a[b][0]=c` que a API da Stripe espera. */
export function encodeForm(params: Params, prefix = ''): [string, string][] {
  const out: [string, string][] = [];
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (v === null) out.push([key, '']);
    else if (Array.isArray(v)) {
      v.forEach((item, i) => {
        if (item !== null && typeof item === 'object') {
          out.push(...encodeForm(item as Params, `${key}[${i}]`));
        } else out.push([`${key}[${i}]`, String(item)]);
      });
    } else if (typeof v === 'object') out.push(...encodeForm(v as Params, key));
    else out.push([key, String(v as string | number | boolean)]);
  }
  return out;
}

export function createStripeApi(secretKey: string, fetchImpl: typeof fetch = fetch): StripeApi {
  if (!/^(sk|rk)_(test|live)_[A-Za-z0-9]+$/.test(secretKey)) {
    throw new Error('STRIPE_SECRET_KEY inválida');
  }
  const livemode = secretKey.includes('_live_');
  async function call(
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    params?: Params,
    idempotencyKey?: string,
  ): Promise<StripeObject> {
    if (!/^\/v1\/[a-z_/]+[A-Za-z0-9_/]*$/.test(path)) throw new Error('caminho Stripe inválido');
    const body = params ? new URLSearchParams(encodeForm(params)).toString() : '';
    const url =
      method === 'GET' && body
        ? `https://api.stripe.com${path}?${body}`
        : `https://api.stripe.com${path}`;
    const headers: Record<string, string> = {
      authorization: `Bearer ${secretKey}`,
      'stripe-version': STRIPE_API_VERSION,
    };
    if (method === 'POST') headers['content-type'] = 'application/x-www-form-urlencoded';
    if (idempotencyKey) headers['idempotency-key'] = idempotencyKey;
    const res = await fetchImpl(url, {
      method,
      headers,
      body: method === 'POST' ? body : undefined,
      signal: AbortSignal.timeout(20_000),
    });
    const json = (await res.json()) as StripeObject;
    if (!res.ok) {
      const err = (json.error ?? {}) as { code?: string; message?: string };
      // A mensagem da Stripe não contém a chave; ainda assim é truncada.
      throw new StripeError(res.status, err.code, (err.message ?? 'stripe_error').slice(0, 300));
    }
    return json;
  }
  return {
    livemode,
    get: (path, params) => call('GET', path, params),
    post: (path, params, key) => call('POST', path, params, key),
    del: (path) => call('DELETE', path),
  };
}

/** Pagina uma listagem da Stripe (starting_after) até `max` itens. */
export async function listAll(
  api: StripeApi,
  path: string,
  params: Params = {},
  max = 10_000,
): Promise<StripeObject[]> {
  const out: StripeObject[] = [];
  let startingAfter: string | undefined;
  for (;;) {
    const page = (await api.get(path, {
      ...params,
      limit: 100,
      ...(startingAfter ? { starting_after: startingAfter } : {}),
    })) as unknown as StripeList;
    out.push(...page.data);
    const last = page.data.at(-1);
    if (!page.has_more || !last || out.length >= max) break;
    startingAfter = String(last.id);
  }
  return out;
}
