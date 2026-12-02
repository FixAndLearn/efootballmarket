import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

test("unlinked callback inbox is service-only, minimal, validates and deduplicates references", async () => {
  const db = new PGlite();
  try {
    await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE SCHEMA auth; CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT current_setting('request.jwt.claim.role', true) $$;`);
    await db.exec(fs.readFileSync("supabase/migrations/20261202212019_unlinked_callback_inbox.sql", "utf8"));
    const record = "SELECT public.record_unlinked_mpesa_callback('paywave','CHK-1','MER-1',true) AS id";
    assert.equal((await db.query<{ok:boolean}>("SELECT has_function_privilege('authenticated','public.record_unlinked_mpesa_callback(text,text,text,boolean)','execute') AS ok")).rows[0].ok, false);
    await assert.rejects(db.query(record), /Service role required/);
    await db.query("SELECT set_config('request.jwt.claim.role','service_role',false)");
    const first = (await db.query<{id:string}>(record)).rows[0].id;
    assert.ok(first); assert.equal((await db.query<{id:string}>(record)).rows[0].id, first);
    assert.equal((await db.query("SELECT * FROM unlinked_mpesa_callback_inbox")).rows.length, 1);
    const audit = await db.query<{id:string}>(`SELECT public.record_unlinked_callback_review('${first}','00000000-0000-4000-8000-000000000002') AS id`);
    assert.ok(audit.rows[0].id);
    await assert.rejects(db.query("SELECT public.record_unlinked_callback_review('00000000-0000-4000-8000-000000000099','00000000-0000-4000-8000-000000000002')"));
    assert.equal((await db.query<{ok:boolean}>("SELECT has_table_privilege('service_role','public.unlinked_callback_review_attempts','insert') AS ok")).rows[0].ok, false);
    await assert.rejects(db.query("SELECT public.record_unlinked_mpesa_callback('paywave','','',true)"), /Invalid unlinked/);
    await assert.rejects(db.query("SELECT public.record_unlinked_mpesa_callback('paywave','CHK?bad','',true)"), /Invalid unlinked/);
    assert.equal((await db.query<{ok:boolean}>("SELECT has_table_privilege('service_role','public.unlinked_mpesa_callback_inbox','update') AS ok")).rows[0].ok, false);
    const columns = (await db.query<{column_name:string}>("SELECT column_name FROM information_schema.columns WHERE table_name='unlinked_mpesa_callback_inbox'")).rows.map(x => x.column_name);
    assert.deepEqual(columns.sort(), ["checkout_request_id","id","merchant_request_id","provider","received_at","reported_success"].sort());
  } finally { await db.close(); }
});
