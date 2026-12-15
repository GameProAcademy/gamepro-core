import { randomBytes } from 'node:crypto';
import { parseArgs } from 'node:util';
import { createPgDb, sslFromEnv } from './db/pg.js';
import { loopbackRedirectsAllowed } from './env.js';
import { createClient } from './identity/clients.js';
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
} else {
  console.error('Uso: cli keys:generate | clients:create --id --app --name --type --redirect');
  process.exit(1);
}
