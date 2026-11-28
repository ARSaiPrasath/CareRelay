import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

test("pilot membership, invitations, concurrent writes and provider quotas in Postgres", async () => {
  const db = new PGlite();
  const clinician = "10000000-0000-0000-0000-000000000001";
  const patient = "10000000-0000-0000-0000-000000000002";
  const stranger = "10000000-0000-0000-0000-000000000003";
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create schema auth;
      create table auth.users (id uuid primary key);
    `);
    await db.query("insert into auth.users values ($1), ($2), ($3)", [clinician, patient, stranger]);
    const migration = new URL("../supabase/migrations/202611280001_care_relay_pilot.sql", import.meta.url);
    await db.exec(await readFile(migration, "utf8"));
    async function scalar(statement, args = []) {
      return (await db.query(statement, args)).rows[0]?.result;
    }
    await db.exec("set role service_role");
    const workspace = await scalar("select public.care_create_workspace($1, '{}'::jsonb) as result", [clinician]);
    const commit = (actor, revision, role) => scalar(
      "select public.care_commit_workspace($1, $2, $3, $4, '{}'::jsonb) as result",
      [actor, workspace, revision, role],
    );
    assert.equal(await commit(stranger, 0, "clinician"), false);
    assert.equal(await commit(clinician, 0, "patient"), false);
    assert.equal(await commit(clinician, 0, "clinician"), true);
    assert.equal(await commit(clinician, 0, "clinician"), false);

    await db.query(`insert into public.care_invitations (token_hash, workspace_id, role, email, expires_at)
      values ('valid', $1, 'patient', 'patient@example.test', now() + interval '1 hour'),
      ('expired', $1, 'patient', 'patient@example.test', now() - interval '1 hour')`, [workspace]);
    const join = (actor, email, token) => scalar("select public.care_accept_invitation($1, $2, $3) as result", [actor, email, token]);
    assert.equal(await join(patient, "patient@example.test", "expired"), false);
    assert.equal(await join(stranger, "stranger@example.test", "valid"), false);
    assert.equal(await join(patient, "patient@example.test", "valid"), true);
    assert.equal(await join(stranger, "patient@example.test", "valid"), false);
    assert.equal(await commit(patient, 1, "patient"), true);

    const reserve = (actor, feature) => scalar("select public.care_reserve_provider_request($1, $2) as result", [actor, feature]);
    assert.equal(await reserve(stranger, "voice"), false);
    assert.equal(await reserve(patient, "extract"), false);
    for (let index = 0; index < 20; index++) assert.equal(await reserve(clinician, "extract"), true);
    assert.equal(await reserve(clinician, "extract"), false);

    for (const role of ["anon", "authenticated"]) {
      await db.exec(`set role ${role}`);
      await assert.rejects(db.query("select state from public.care_workspaces"), /permission denied/);
      await assert.rejects(join(stranger, "patient@example.test", "valid"), /permission denied/);
    }
  } finally {
    await db.close();
  }
});
