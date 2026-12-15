export const STRIPE_SUBSCRIPTION_STATUSES = [
  'incomplete',
  'incomplete_expired',
  'trialing',
  'active',
  'past_due',
  'canceled',
  'unpaid',
  'paused',
] as const;
export type StripeSubscriptionStatus = (typeof STRIPE_SUBSCRIPTION_STATUSES)[number];

export type FinancialStatus =
  'pending' | 'trial' | 'paid' | 'past_due' | 'unpaid' | 'canceled' | 'expired' | 'paused';
export type AccessStatus = 'none' | 'active' | 'grace' | 'suspended' | 'ended';
export type GrantStatus = 'active' | 'grace' | 'suspended' | 'revoked' | 'expired';

const FINANCIAL: Record<StripeSubscriptionStatus, FinancialStatus> = {
  incomplete: 'pending',
  incomplete_expired: 'expired',
  trialing: 'trial',
  active: 'paid',
  past_due: 'past_due',
  canceled: 'canceled',
  unpaid: 'unpaid',
  paused: 'paused',
};

export interface DerivedState {
  financial: FinancialStatus;
  access: AccessStatus;
  pastDueSince: Date | null;
  graceUntil: Date | null;
}

/**
 * Estado financeiro e de acesso a partir do status da Stripe (fonte da verdade financeira).
 * `past_due` mantém acesso em carência por `graceDays` contados da primeira falha; depois, `suspended`.
 * `unpaid` e `paused` suspendem; `canceled` e `incomplete_expired` encerram; `incomplete` nunca concede.
 */
export function deriveState(
  status: StripeSubscriptionStatus,
  previousPastDueSince: Date | null,
  eventTime: Date,
  now: Date,
  graceDays: number,
): DerivedState {
  const financial = FINANCIAL[status];
  if (status === 'past_due') {
    const since = previousPastDueSince ?? eventTime;
    const graceUntil = new Date(since.getTime() + graceDays * 86_400_000);
    return {
      financial,
      access: now < graceUntil ? 'grace' : 'suspended',
      pastDueSince: since,
      graceUntil,
    };
  }
  const access: AccessStatus =
    status === 'active' || status === 'trialing'
      ? 'active'
      : status === 'unpaid' || status === 'paused'
        ? 'suspended'
        : status === 'incomplete'
          ? 'none'
          : 'ended';
  return { financial, access, pastDueSince: null, graceUntil: null };
}

/** Status do direito de acesso correspondente ao estado de acesso da assinatura. */
export function grantStatusFor(access: AccessStatus): GrantStatus | null {
  switch (access) {
    case 'active':
      return 'active';
    case 'grace':
      return 'grace';
    case 'suspended':
      return 'suspended';
    case 'ended':
      return 'expired';
    case 'none':
      return null;
  }
}
