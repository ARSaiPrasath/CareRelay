import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { createClient } from "@supabase/supabase-js";

async function findClinician(auth, email) {
  let page = 1;
  while (page) {
    const { data, error } = await auth.admin.listUsers({ page, perPage: 100 });
    if (error) throw new Error("Supabase could not look up the clinician. Check the project URL and secret key.");
    const account = data.users.find((user) => user.email?.toLowerCase() === email);
    if (account) return account;
    page = data.nextPage;
  }
}

async function main() {
  const checkOnly = process.argv[2] === "--check";
  if (!checkOnly && (!process.stdin.isTTY || !process.stdout.isTTY)) {
    throw new Error("Run the password reset directly in your terminal.");
  }

  process.loadEnvFile(".env.local");
  const { NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY } = process.env;
  const email = process.env.CARERELAY_BOOTSTRAP_CLINICIAN_EMAIL?.trim().toLowerCase();
  if (!NEXT_PUBLIC_SUPABASE_URL || !SUPABASE_SECRET_KEY || !email) {
    throw new Error("Set the Supabase project URL, secret key, and clinician email in .env.local.");
  }
  const url = new URL(NEXT_PUBLIC_SUPABASE_URL);
  const local = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) {
    throw new Error("Use an HTTPS Supabase project URL.");
  }

  const { auth } = createClient(url.origin, SUPABASE_SECRET_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
  const account = await findClinician(auth, email);
  if (!account?.email_confirmed_at) throw new Error("The configured clinician must exist and have a confirmed email in Supabase.");
  if (checkOnly) {
    console.log("The configured clinician is confirmed and available for a password reset.");
    return;
  }

  const muted = new Writable({ write(_chunk, _encoding, done) { done(); } });
  const terminal = createInterface({ input: process.stdin, output: muted, terminal: true });
  const abort = new AbortController();
  terminal.on("SIGINT", () => abort.abort());
  try {
    process.stdout.write(`New password for ${email} on ${url.host} (12 or more characters, input hidden): `);
    const password = await terminal.question("", { signal: abort.signal });
    process.stdout.write("\n");
    if (password.length < 12) throw new Error("Use at least 12 characters.");
    process.stdout.write("Repeat the new password (input hidden): ");
    const confirmation = await terminal.question("", { signal: abort.signal });
    process.stdout.write("\n");
    if (password !== confirmation) throw new Error("The two entries differ. Run the command again.");
    const { error } = await auth.admin.updateUserById(account.id, { password });
    if (error) throw new Error("Supabase rejected the password update. Check your project’s password rules.");
    console.log("Password updated. Sign in to CareRelay with the new password.");
  } finally {
    terminal.close();
  }
}

try {
  await main();
} catch (error) {
  if (error.name === "AbortError") console.error("\nPassword reset canceled.");
  else if (error.code === "ENOENT") console.error("Could not find .env.local in the CareRelay folder.");
  else console.error(error.message);
  process.exitCode = 1;
}
