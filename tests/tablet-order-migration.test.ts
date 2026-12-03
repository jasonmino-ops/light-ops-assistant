import '../scripts/test/isolate-test-environment.cjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID, createHash } from 'node:crypto';
import pg from 'pg';
const tableNames = ['TabletDevice', 'TabletSubmission', 'TabletStorePolicy'];
test('real local PostgreSQL migration candidate: rollback, additive preservation, constraints and least-privilege probe', async () => {
    const source = process.env.TABLET_TEST_DATABASE_URL;
    assert.ok(source, 'explicit local test database required');
    const u = new URL(source);
    assert.ok(['127.0.0.1', 'localhost'].includes(u.hostname) && u.pathname === '/tablet_order_test');
    const candidate = process.env.TABLET_CANDIDATE_SQL, baseline = process.env.TABLET_BASELINE_SQL;
    assert.ok(candidate && baseline, 'sealed candidate and baseline SQL evidence required');
    const sql = readFileSync(candidate, 'utf8'), base = readFileSync(baseline, 'utf8');
    assert.match(sql, /BEGIN;/);
    assert.match(sql, /COMMIT;/);
    assert.doesNotMatch(sql, /\b(?:DROP|TRUNCATE|DELETE FROM)\b/i);
    for (const match of sql.matchAll(/ALTER TABLE public\."([^"]+)"/g))
        assert.ok(tableNames.includes(match[1]));
    const suffix = randomUUID().replaceAll('-', '').slice(0, 12), name = `tablet_order_migration_${suffix}`, role = `tablet_probe_${suffix}`, admin = new pg.Client({ connectionString: source });
    await admin.connect();
    let client: pg.Client | undefined;
    try {
        await admin.query(`CREATE DATABASE "${name}" TEMPLATE template0`);
        u.pathname = '/' + name;
        client = new pg.Client({ connectionString: u.toString() });
        await client.connect();
        await client.query(base);
        await client.query(`INSERT INTO "Tenant" (id,name,"updatedAt") VALUES ('tablet-sentinel','SYNTHETIC PRESERVATION',now()); INSERT INTO "Store" (id,"tenantId",code,name,"updatedAt") VALUES ('tablet-sentinel-store','tablet-sentinel','MIGRATION-SENTINEL','SYNTHETIC',now())`);
        const snapshot = async () => { const r = await client!.query(`SELECT c.relname,a.attname,pg_catalog.format_type(a.atttypid,a.atttypmod) typ,a.attnotnull,pg_get_expr(d.adbin,d.adrelid) def FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped LEFT JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum WHERE n.nspname='public' AND c.relkind='r' AND c.relname NOT LIKE 'Tablet%' ORDER BY c.relname,a.attnum`); return createHash('sha256').update(JSON.stringify(r.rows)).digest('hex'); };
        const before = await snapshot();
        await assert.rejects(() => client!.query(sql.replace(/COMMIT;\s*$/, 'SELECT 1/0;\nCOMMIT;')));
        await client.query('ROLLBACK');
        assert.equal((await client.query(`SELECT count(*)::int n FROM pg_tables WHERE schemaname='public' AND tablename LIKE 'Tablet%'`)).rows[0].n, 0);
        assert.equal(await snapshot(), before);
        await client.query(sql);
        assert.equal(await snapshot(), before);
        assert.equal((await client.query(`SELECT name FROM "Tenant" WHERE id='tablet-sentinel'`)).rows[0].name, 'SYNTHETIC PRESERVATION');
        const check = await client.query(`SELECT c.relname,c.relrowsecurity,count(co.oid) FILTER (WHERE co.contype='c')::int checks FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace LEFT JOIN pg_constraint co ON co.conrelid=c.oid WHERE n.nspname='public' AND c.relname=ANY($1::text[]) GROUP BY c.relname,c.relrowsecurity`, [tableNames]);
        assert.equal(check.rows.length, 3);
        assert.ok(check.rows.every(r => r.relrowsecurity && r.checks > 0));
        assert.equal((await client.query(`SELECT count(*)::int n FROM pg_trigger WHERE tgname='TabletSubmission_immutable' AND NOT tgisinternal`)).rows[0].n, 1);
        await client.query(`CREATE ROLE "${role}" NOLOGIN; GRANT USAGE ON SCHEMA public TO "${role}"; GRANT SELECT,INSERT,UPDATE ON public."TabletDevice",public."TabletStorePolicy",public."TabletSubmission" TO "${role}"; SET ROLE "${role}"`);
        assert.equal((await client.query('SELECT * FROM public."TabletStorePolicy"')).rows.length, 0);
        await assert.rejects(() => client!.query(`INSERT INTO public."TabletStorePolicy" (id,"tenantId","storeId") VALUES ($1,'tablet-sentinel','tablet-sentinel-store')`, [randomUUID()]), /row-level security/);
        await client.query(`RESET ROLE; CREATE POLICY tablet_synthetic_app ON public."TabletStorePolicy" TO "${role}" USING (true) WITH CHECK (true); SET ROLE "${role}"`);
        await client.query(`INSERT INTO public."TabletStorePolicy" (id,"tenantId","storeId") VALUES ($1,'tablet-sentinel','tablet-sentinel-store')`, [randomUUID()]);
        await assert.rejects(() => client!.query('DELETE FROM public."TabletStorePolicy"'), /permission denied/);
        await client.query('RESET ROLE');
    }
    finally {
        await client?.end();
        await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
        await admin.query(`DROP ROLE IF EXISTS "${role}"`);
        await admin.end();
    }
});
