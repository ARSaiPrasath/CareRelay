import { readFile } from "node:fs/promises";
import { JWT } from "google-auth-library";
import { z } from "zod";

const serviceAccount = z.object({
  type: z.literal("service_account"),
  client_email: z.email(),
  private_key: z.string().startsWith("-----BEGIN PRIVATE KEY-----"),
  project_id: z.string().min(1),
});

let credentialClient: Promise<JWT> | undefined;

export function googleCloudConfigured() {
  return Boolean(process.env.GOOGLE_CLOUD_SERVICE_ACCOUNT_JSON?.trim()
    || process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim());
}

async function createClient() {
  const inline = process.env.GOOGLE_CLOUD_SERVICE_ACCOUNT_JSON?.trim();
  const file = process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim();
  if (!inline && !file) throw new Error("Google Cloud credentials are unavailable");
  const raw = inline || await readFile(file!, "utf8");
  const credentials = serviceAccount.parse(JSON.parse(raw.replace(/^\uFEFF/, "")));
  return new JWT({
    email: credentials.client_email,
    key: credentials.private_key,
    quotaProjectId: credentials.project_id,
    scopes: ["https://www.googleapis.com/auth/cloud-platform"],
  });
}

export async function googleCloudHeaders(url: string) {
  credentialClient ??= createClient().catch((error: unknown) => {
    credentialClient = undefined;
    throw error;
  });
  const credentials = await credentialClient;
  const headers = new Headers(await credentials.getRequestHeaders(url));
  headers.set("Content-Type", "application/json");
  return headers;
}
