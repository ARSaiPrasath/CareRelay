# CareRelay

CareRelay is a voice-first recovery coordination demo for a fictional patient and care team. Its role-specific screens use Next.js, React, TypeScript, Tailwind CSS, shadcn/ui, and Lucide. Use synthetic documents, recordings, and conversations throughout.

## Run locally

Use Node.js 20.9 or later and pnpm.

```sh
pnpm install
pnpm dev
```

Open [CareRelay on localhost](http://localhost:3000). Run `pnpm typecheck` for TypeScript checks and `pnpm build` followed by `pnpm start` for the production server. Build and dev commands prepare the bundled OCR assets.

For a submission review with Docker running, stop any local dev server on port 3000 and run `docker compose up --build`. Compose starts the production app in demo mode without API keys. If you already have a pilot `.env.local`, you can run the same demo directly in PowerShell with `$env:CARERELAY_MODE='demo'; pnpm dev`.

### Demo versus pilot mode

`CARERELAY_MODE` chooses authentication and persistence, not a different UI version:

| Mode | Identity and data | Purpose |
| --- | --- | --- |
| `demo` (also the current fallback when the value is absent or is not `pilot`) | No sign-in; fictional Lakshmi Amma plan in this browser's `care-relay/v2/demo` storage; role switcher and Reset demo | Hackathon exploration without secret keys |
| `pilot` | Supabase sign-in, account-assigned role, and shared server workspace; requires configured Supabase and membership | Testing with separate invited accounts/devices |

Both render the same `Workspace` and role-specific components. A patient gets the simplified patient navigation in either mode; clinicians and caregivers get their own screens. Clinician code is retained, and the demo presenter menu can still select it. Demo state does not copy to the pilot database. Local demo changes synchronize only across tabs in the same browser profile and origin, not across devices. Restart the server after changing mode; Docker explicitly sets `demo`.

Run `node --test tests/*.test.mjs` for patient Q&A, teach-back, clinician approval, caregiver reconciliation, warning escalation, and embedded Postgres tests. Run the [voice rehearsal](docs/DEMO_SCRIPT_AND_GATE0.md) on the presentation device to check actual Tamil microphone recognition and playback.

## Supabase pilot on Vercel

1. Create a dedicated Supabase project for fictional data. Apply [the pilot migration](supabase/migrations/202611280001_care_relay_pilot.sql) with Supabase migrations or run it once in the new project's SQL Editor. Disable public signups in Supabase Auth, and create confirmed email/password accounts for the clinician and any participants you plan to invite.
2. Set `CARERELAY_MODE=pilot`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, and `CARERELAY_BOOTSTRAP_CLINICIAN_EMAIL` in Vercel or in local `.env.local`. The bootstrap email must match the confirmed clinician account. Keep the Supabase secret and any provider keys server-side. [Vercel environment variables](https://vercel.com/docs/environment-variables)
3. Deploy as a Next.js project on Vercel with those variables configured for the target environment. Sign in as the clinician to initialize an empty workspace. Open **Reconcile**, enter the confirmed account's email and intended role, and copy the invitation. Send each invite privately to its intended tester. The tester signs in through the link to join the workspace. Links expire after 24 hours and can be used once by the matching account.
4. From separate browser profiles or devices, verify that the clinician can publish a plan, the patient can read it and complete a care check, and the caregiver can acknowledge a handover. Check that a signed-in account without an invitation has no access. Run `pnpm test:pilot-db` to check the migration, grants, invite redemption, revision checks, and request limits against embedded Postgres.

Pilot mode uses one workspace and one role per account. Postgres stores the care state with an atomic revision check, along with membership and invitations. Uploaded files are processed into source text by the current import workflow. The original PDF/image and raw microphone recordings are not stored by CareRelay. Network confirmations and permission tests should use fictional records.

## Dictate with the Wispr Flow app

The seeded demo starts with browser speech recognition. Use the voice setup controls to switch to the installed Flow app if browser recognition is unavailable or inaccurate. Browser speech recognition needs a supported browser and may depend on an online recognition service; no application API key is required. The optional Wispr API adapter requires separately approved access, which the hackathon Flow Pro benefit does not itself provide.

Flow remains the default voice input for the pilot and works within the installed app's dictation limits. On **Talk** or **Start care check**, choose **Dictate with Flow** to focus the transcript field. Dictate fictional text using the Flow shortcut. If Flow pastes into the focused field, CareRelay opens the review and focuses the **Reply with Wispr Flow** field. Dictate “Yes, right” or “Try again”, or use their Tamil or Hindi equivalents. The review button is available if your Flow setup inserts text without a browser paste event. On Windows the default push-to-talk shortcut is **Ctrl + Windows**. Select Tamil in Flow's languages before testing Tamil. [Wispr Flow setup](https://docs.wisprflow.ai/articles/3152211871-setup-guide) · [Dictation languages](https://docs.wisprflow.ai/articles/3191899797)

### Optional Voice Interface API

For direct in-app dictation, check the hackathon participant dashboard for API access or request Voice Interface API approval from Wispr. Once approved, create a key in the [Wispr Developer Platform](https://platform.wisprflow.ai), save it as `WISPR_API_KEY` in Vercel or `.env.local`, and select **Wispr Voice Interface API** under **Wispr → Setup & privacy**. API usage is metered separately from Flow Pro. Wispr's documentation describes charges after available credits are used. [Wispr API quickstart](https://api-docs.wisprflow.ai/quickstart) · [Usage and billing](https://api-docs.wisprflow.ai/usage_billing)

### Optional Google Cloud translation and multilingual audio

Enable **Cloud Translation API** and **Cloud Text-to-Speech API** in one billing-enabled Google Cloud pilot project. Create a dedicated service account with **Service Usage Consumer** and a JSON key. On Windows, keep the downloaded key outside the repo and set `GOOGLE_APPLICATION_CREDENTIALS` to its absolute path in `.env.local` using forward slashes. On Vercel, store the JSON in `GOOGLE_CLOUD_SERVICE_ACCOUNT_JSON` as a server-side secret. Restart or redeploy after configuring credentials. [Google Cloud TTS setup](https://docs.cloud.google.com/text-to-speech/docs/get-started) · [Service account keys](https://docs.cloud.google.com/iam/docs/keys-create-delete)

Use **Wispr → Voice kit** for prompts that draft localized instructions with Flow Transforms. The clinician can also choose **Draft Tamil with Google Translate** under **Review localized instructions**. Review the draft and approve the plan before sharing it. Playback uses matching device voices when possible. With Google configured, English, Tamil, Hindi, and Hinglish playback can use Google Text-to-Speech when a matching device voice is unavailable. Wispr handles dictation independently of playback.

## Test from scratch

1. Choose **Clinician** from the role switcher and open **Care plan**. Import fictional discharge instructions or a consultation transcript, or add an instruction manually. Review conflicts and confirm critical details before approving v1.
2. Choose **Patient** from the role switcher. From **Today**, ask about the verified plan in **Talk** or select **Start care check** to explain it in your own words. Choose a language and speak or type, then confirm the transcript.
3. In **Care team**, propose an assignment under **Handovers**. Switch to the assigned caregiver to acknowledge it. The discrepancy list tracks responsibility gaps and overlaps.
4. Switch to **Clinician**, open a revision, change and review an instruction, then approve v2. Affected assessments become stale and notifications open the relevant teach-back topic.
5. Submit a fictional check-in in **Recovery overview**. Include a warning sign from your verified plan to exercise the urgent alert and review the entry in **Care team → Escalations**.
6. Open **Wispr Companion** for the Flow-ready dictionary CSV, transform templates, clinician-approved snippets, and dictation settings.

## Data and integrations

- The browser demo opens with a fictional verified plan for Lakshmi Amma and caregivers Karthik and Meena. It persists in an isolated `care-relay/v2/demo` namespace, with role selection scoped to the tab. Reset demo replaces only that demo state; existing browser workspaces and Supabase pilot data are untouched. Same-origin tabs in the same browser profile share updates. Pilot workspaces start empty and use server persistence. The [shared data schema](schemas/care-relay.schema.json) describes the persisted records.
- Source imports support text, text-based PDFs, and English image OCR in the browser. Review extracted text, citations, and amber review fields against the original. For scans or unreadable files, paste or dictate from the preview.
- Import a Notetaker export through **Care plan → Import source → Consultation transcript**. In demo mode, **Load simulated Notetaker transcript** fills a fictional example that conflicts with the preloaded discharge plan. The simulation runs locally and uses no Wispr connection.
- Browser speech recognition and playback depend on the device’s supported languages and voices. Wispr Flow uses system dictation into the focused field. Typed responses work without a microphone.
- Copy `.env.example` to `.env.local` to configure optional server integrations. `WISPR_API_KEY` enables the Wispr voice route. `AI_GATEWAY_API_KEY` and `CARERELAY_EXTRACTION_MODEL` enable consented, source-grounded AI classification. The default extraction and teach-back checks work without keys. [Wispr REST API](https://api-docs.wisprflow.ai/rest_api_quickstart) · [Next.js environment variables](https://nextjs.org/docs/app/guides/environment-variables)
