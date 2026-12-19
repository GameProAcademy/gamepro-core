import { randomBytes } from 'node:crypto';
import { parseArgs } from 'node:util';
import { createPgDb, sslFromEnv } from './db/pg.js';
import { loopbackRedirectsAllowed } from './env.js';
import { createClient } from './identity/clients.js';
import { findUserByEmail } from './identity/users.js';
import { audit } from './lib/audit.js';
import { ADMIN_ROLES, grantRole } from './billing/rbac.js';
import { seedTestModePolicies } from './billing/catalog.js';
import { SecretBox } from './lib/secret-box.js';
import { generateSigningJwks, randomSecret } from './oidc/keys.js';

const [command, ...rest] = process.argv.slice(2);

if (command === 'keys:generate') {
  // Saída destinada ao gerenciador de variáveis do ambiente (Railway). Não commitar.
  console.log(`OIDC_JWKS=${await generateSigningJwks()}`);
  console.log(`COOKIE_KEYS=${randomSecret(32)},${randomSecret(32)}`);
  console.log(`CLIENT_SECRET_ENCRYPTION_KEY=${randomBytes(32).toString('base64')}`);
} else if (command === 'clients:create') {
  const { values } = parseArgs({
    args: rest,
    options: {
      id: { type: 'string' },
      app: { type: 'string' },
      name: { type: 'string' },
      type: { type: 'string', default: 'public' },
      redirect: { type: 'string', multiple: true },
      'post-logout': { type: 'string', multiple: true, default: [] },
      backchannel: { type: 'string' },
    },
  });
  const url = process.env.DATABASE_URL;
  const key = process.env.CLIENT_SECRET_ENCRYPTION_KEY;
  if (!url || !key) throw new Error('DATABASE_URL e CLIENT_SECRET_ENCRYPTION_KEY são obrigatórias');
  const db = createPgDb(url, sslFromEnv(process.env));
  try {
    const out = await createClient(
      db,
      new SecretBox(key),
      {
        clientId: values.id ?? '',
        applicationKey: values.app ?? '',
        name: values.name ?? '',
        type: values.type === 'confidential' ? 'confidential' : 'public',
        redirectUris: values.redirect ?? [],
        postLogoutRedirectUris: values['post-logout'],
        ...(values.backchannel ? { backchannelLogoutUri: values.backchannel } : {}),
      },
      {
        allowLoopback: loopbackRedirectsAllowed({
          NODE_ENV: process.env.NODE_ENV === 'production' ? 'production' : 'development',
          ALLOW_LOOPBACK_REDIRECTS:
            process.env.ALLOW_LOOPBACK_REDIRECTS === 'true' ? 'true' : 'false',
        }),
      },
    );
    console.log(JSON.stringify(out, null, 2));
  } finally {
    await db.close();
  }
} else if (command === 'admin:grant' || command === 'billing:seed-test-policies') {
  // admin:grant <email> <papel> — bootstrap do primeiro super_admin (depois, pelo Admin).
  // billing:seed-test-policies — políticas do produto de teste; recusado com STRIPE_MODE=live.
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL é obrigatória');
  const db = createPgDb(url, sslFromEnv(process.env));
  try {
    if (command === 'admin:grant') {
      const [email, role] = rest;
      const parsedRole = ADMIN_ROLES.find((r) => r === role);
      if (!email || !parsedRole)
        throw new Error(`Uso: admin:grant <email> <${ADMIN_ROLES.join('|')}>`);
      const user = await findUserByEmail(db, email);
      if (!user) throw new Error('Nenhum GamePro ID com esse e-mail');
      const changed = await grantRole(db, user.id, parsedRole, null);
      await audit(db, {
        actorType: 'system',
        action: 'admin.role.grant',
        targetType: 'user',
        targetId: user.id,
        outcome: 'success',
        metadata: { role: parsedRole, via: 'cli' },
      });
      console.log(changed ? `Papel ${parsedRole} concedido.` : 'Já tinha esse papel.');
      if (!user.mfa_email_enabled)
        console.log('Recomendado: ativar a verificação em duas etapas (Admin → Minha segurança).');
    } else {
      const mode = process.env.STRIPE_MODE === 'live' ? 'live' : 'test';
      console.log(`Políticas criadas: ${await seedTestModePolicies(db, mode)}`);
    }
  } finally {
    await db.close();
  }
} else {
  console.error(
    'Uso: cli keys:generate | clients:create --id --app --name --type --redirect | admin:grant <email> <papel> | billing:seed-test-policies',
  );
  process.exit(1);
}
