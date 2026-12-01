import { neon } from '@neondatabase/serverless';
import { createHash, randomBytes } from 'node:crypto';

type EncryptedSnapshot = { version: 1; iv: string; ciphertext: string };
const COOKIE = 'lifetwin_health_store';
const MAX_BYTES = 1_500_000;

function readCookie(header = ''): string | null {
  const item = header.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${COOKIE}=`));
  if (!item) return null;
  try { return decodeURIComponent(item.slice(COOKIE.length + 1)); } catch { return null; }
}

function readUserId(req: any): string | null {
  const raw = req.method === 'PUT' ? req.body?.userId : new URL(req.url || '/', 'https://lifetwin.invalid').searchParams.get('userId');
  return typeof raw === 'string' && /^[a-zA-Z0-9._-]{1,120}$/.test(raw) ? raw : null;
}

export default async function handler(req: any, res: any) {
  if (!['GET', 'PUT', 'DELETE'].includes(req.method || '')) {
    res.setHeader('Allow', 'GET, PUT, DELETE');
    return res.status(405).json({ error: 'Method not allowed.' });
  }
  if (!process.env.DATABASE_URL) return res.status(503).json({ error: 'Persistent health-data storage is not configured yet.' });
  const userId = readUserId(req);
  if (!userId) return res.status(400).json({ error: 'A valid LifeTwin profile is required.' });

  let session = readCookie(req.headers.cookie);
  if (!session) {
    session = randomBytes(32).toString('base64url');
    const secure = process.env.VERCEL || req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
    res.setHeader('Set-Cookie', `${COOKIE}=${encodeURIComponent(session)}; Path=/api/health-data; Max-Age=31536000; HttpOnly; SameSite=Strict${secure}`);
  }
  const ownerKey = createHash('sha256').update(`${session}:${userId}`).digest('hex');
  const sql = neon(process.env.DATABASE_URL);
  try {
    await sql`CREATE TABLE IF NOT EXISTS lifetwin_health_csv_snapshots (
      owner_key text PRIMARY KEY,
      snapshot jsonb NOT NULL,
      updated_at timestamptz NOT NULL DEFAULT now()
    )`;
    if (req.method === 'GET') {
      const rows = await sql`SELECT snapshot FROM lifetwin_health_csv_snapshots WHERE owner_key = ${ownerKey} LIMIT 1`;
      return res.status(200).json({ encrypted: rows.length ? rows[0].snapshot : null });
    }
    if (req.method === 'DELETE') {
      await sql`DELETE FROM lifetwin_health_csv_snapshots WHERE owner_key = ${ownerKey}`;
      return res.status(200).json({ ok: true });
    }
    const rawSize = Buffer.byteLength(JSON.stringify(req.body ?? {}), 'utf8');
    if (rawSize > MAX_BYTES) return res.status(413).json({ error: 'The health-data import is too large.' });
    const encrypted = req.body?.encrypted as Partial<EncryptedSnapshot> | undefined;
    if (!encrypted || encrypted.version !== 1 || typeof encrypted.iv !== 'string' || typeof encrypted.ciphertext !== 'string' || encrypted.iv.length > 64 || encrypted.ciphertext.length > MAX_BYTES * 2) {
      return res.status(400).json({ error: 'The encrypted health-data snapshot is invalid.' });
    }
    await sql`INSERT INTO lifetwin_health_csv_snapshots (owner_key, snapshot, updated_at)
      VALUES (${ownerKey}, ${JSON.stringify(encrypted)}::jsonb, now())
      ON CONFLICT (owner_key) DO UPDATE SET snapshot = EXCLUDED.snapshot, updated_at = now()`;
    return res.status(200).json({ ok: true });
  } catch (error) {
    console.error('Health CSV storage request failed:', error instanceof Error ? error.message : 'unknown error');
    return res.status(500).json({ error: 'Could not save health data right now. Your local import is still available.' });
  }
}

