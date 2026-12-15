import { z } from 'zod';
import type { Db } from '../db/db.js';

/** Envelope mínimo de um evento Stripe; o objeto é validado por tipo no processador. */
export const stripeEventSchema = z.object({
  id: z.string().regex(/^evt_[A-Za-z0-9]+$/),
  object: z.literal('event'),
  type: z.string().min(1).max(100),
  livemode: z.boolean(),
  created: z.number().int().positive(),
  api_version: z.string().nullable().optional(),
  data: z.object({ object: z.record(z.string(), z.unknown()) }),
});
export type StripeEvent = z.infer<typeof stripeEventSchema>;

/** Grava o evento uma única vez. `duplicate` = já recebido (a Stripe reenvia; responder 2xx). */
export async function storeEvent(db: Db, e: StripeEvent): Promise<'stored' | 'duplicate'> {
  const rows = await db.query<{ id: number }>(
    `insert into stripe_webhook_events (stripe_event_id, type, livemode, api_version, event_created, payload)
     values ($1, $2, $3, $4, $5, $6)
     on conflict (stripe_event_id) do nothing returning id`,
    [e.id, e.type, e.livemode, e.api_version ?? null, e.created, e as Record<string, unknown>],
  );
  return rows.length ? 'stored' : 'duplicate';
}
