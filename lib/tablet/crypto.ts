import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { canonical, invariant, object } from './contracts';
export const hash = (value: string) => createHash('sha256').update(value).digest('hex');
export const randomToken = () => randomBytes(32).toString('hex');
export function secret() { const s = process.env.AUTH_SECRET; invariant(s && s.length >= 32 && s !== 'dev-secret-change-in-production', 'TABLET_SECRET_UNAVAILABLE', 503); return s; }
export function equal(a: string, b: string) { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); }
export function sign(purpose: string, value: unknown) {
    const payload = Buffer.from(canonical({ purpose, value })).toString('base64url');
    return `${payload}.${createHmac('sha256', secret()).update(`tablet-v1:${payload}`).digest('base64url')}`;
}
export function verify<T>(purpose: string, token: string): T {
    invariant(typeof token === 'string' && token.length <= 4096, 'INVALID_SIGNATURE');
    const [payload, signature, extra] = token.split('.');
    invariant(payload && signature && !extra && equal(signature, createHmac('sha256', secret()).update(`tablet-v1:${payload}`).digest('base64url')), 'INVALID_SIGNATURE');
    let decoded: Record<string, unknown>;
    try {
        decoded = object(JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')));
    }
    catch {
        throw new Error('INVALID_SIGNATURE');
    }
    invariant(decoded.purpose === purpose, 'INVALID_SIGNATURE');
    return decoded.value as T;
}
function derive(code: string, salt: string) {
    const peppered = createHmac('sha256', secret()).update(`tablet-handoff-v1:${code}`).digest('hex');
    return new Promise<Buffer>((resolve, reject) => scrypt(peppered, salt, 32, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }, (err, key) => err ? reject(err) : resolve(key)));
}
export async function hashHandoff(code: string) {
    invariant(/^\d{8,12}$/.test(code) && !/^(\d)\1+$/.test(code) && !'01234567890123456789'.includes(code) && !'98765432109876543210'.includes(code), 'WEAK_HANDOFF_CODE', 400);
    const salt = randomBytes(16).toString('hex');
    return `scrypt-v1:${salt}:${(await derive(code, salt)).toString('hex')}`;
}
export async function verifyHandoff(code: string, encoded: string | null) {
    if (!encoded || !/^\d{8,12}$/.test(code))
        return false;
    const [version, salt, digest, extra] = encoded.split(':');
    invariant(version === 'scrypt-v1' && /^[0-9a-f]{32}$/.test(salt) && /^[0-9a-f]{64}$/.test(digest) && !extra, 'HANDOFF_CONFIGURATION_INVALID', 503);
    return equal((await derive(code, salt)).toString('hex'), digest);
}
export function pairingCode() { const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; return [...randomBytes(26)].map(n => alphabet[n & 31]).join(''); }
