import { NextResponse, type NextRequest } from 'next/server';
import { DiningCommandError } from '@/lib/dine-in/types';
import { randomUUID } from 'node:crypto';
import { TabletError, invariant } from './contracts';
export const noStore = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
export function json(data: unknown, outcome = 'OK', status = 200) {
    return new NextResponse(JSON.stringify({ protocol: 1, operationId: randomUUID(), serverNow: new Date().toISOString(), outcome, data }, (_, v) => typeof v === 'bigint' ? v.toString() : v), { status, headers: { ...noStore, 'Content-Type': 'application/json' } });
}
export const TABLET_PRODUCTION_ORIGIN = 'https://elifekh.com';
export function requireTabletOrigin(req: NextRequest) {
    const origin = req.nextUrl.origin;
    const local = process.env.NODE_ENV !== 'production' && ['localhost', '127.0.0.1', '[::1]'].includes(req.nextUrl.hostname);
    invariant(origin === TABLET_PRODUCTION_ORIGIN || local, 'CANONICAL_ORIGIN_REQUIRED', 403);
}
export function requireSameOrigin(req: NextRequest) {
    requireTabletOrigin(req);
    invariant(req.headers.get('origin') === req.nextUrl.origin && req.headers.get('sec-fetch-site') === 'same-origin', 'ORIGIN_REJECTED', 403);
    invariant((req.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase() === 'application/json', 'JSON_REQUIRED', 415);
}
export async function readJson(req: NextRequest) {
    requireSameOrigin(req);
    invariant(Number(req.headers.get('content-length') ?? 0) <= 128 * 1024, 'BODY_TOO_LARGE', 413);
    const reader = req.body?.getReader();
    invariant(reader, 'INVALID_JSON', 400);
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
        const result = await reader.read();
        if (result.done)
            break;
        size += result.value.length;
        if (size > 128 * 1024) {
            await reader.cancel();
            throw new TabletError('BODY_TOO_LARGE', 413);
        }
        ;
        chunks.push(result.value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.length;
    }
    try {
        return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes), (k, v) => { if (['__proto__', 'constructor', 'prototype'].includes(k))
            throw Error(); return v; }) as unknown;
    }
    catch {
        throw new TabletError('INVALID_JSON', 400);
    }
}
export async function handle(fn: () => Promise<NextResponse>) {
    try {
        return await fn();
    }
    catch (error) {
        if (error instanceof TabletError || error instanceof DiningCommandError)
            return json({ code: error.code, details: error.details }, 'UNKNOWN', error.status);
        // No raw exception, credential, query or connection details go to a guest.
        return json({ code: 'RESULT_UNKNOWN' }, 'UNKNOWN', 500);
    }
}
export function setDeviceCookie(response: NextResponse, name: string, token: string, seconds: number) {
    response.cookies.set(name, token, { httpOnly: true, secure: true, sameSite: 'strict', path: '/api/tablet', maxAge: seconds });
}
