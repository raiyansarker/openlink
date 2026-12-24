# OpenLink email catalog

This package contains email-safe React Email templates. The templates intentionally use their own primitives and inline styles instead of importing application UI components: email clients do not run the app’s component CSS or Astryx runtime.

## Templates

| Template                               | Backend flow                                | Status              |
| -------------------------------------- | ------------------------------------------- | ------------------- |
| `workspace-invite`                     | Organization member invite and resend       | Ready               |
| `member-joined`                        | Invite accepted notification               | Ready               |
| `welcome`                              | New account/workspace onboarding            | Ready               |
| `email-verification`                   | Better Auth email verification              | Ready               |
| `password-reset`                       | Better Auth password reset                  | Ready               |
| `security-alert`                       | New session, passkey, or suspicious sign-in | Ready               |
| API key created                        | API key lifecycle                           | Planned integration |
| API key revoked or rotated             | API key lifecycle                           | Planned integration |
| Domain verified or verification failed | Custom-domain verification                  | Planned integration |
| `weekly-analytics-digest`               | Link analytics and click reporting          | Ready               |

## Local preview

```sh
bun run dev --filter=@openlink/email
```

The preview server runs on port `3001`. Build all templates with `bun run build --filter=@openlink/email`.

Each template accepts optional `baseUrl` and `logoUrl` props. `baseUrl` is used for shared footer links, while `logoUrl` defaults to `/logo192.png` for previews. When sending an email, pass the application URL and the absolute URL for the hosted PNG, for example `baseUrl="https://app.example.com"` and `logoUrl="https://app.example.com/logo192.png"`.

## Sending

`renderEmail(message)` turns an `EmailMessage` (`{ template, props }`) into a subject, HTML and plain text. The web app never sends inline: it starts a run of the `openlink-email` Cloudflare Workflow (`EmailWorkflow` in `apps/web/src/server/email/`), which renders the email and delivers it through Loops or Amazon SES in production (Mailtrap Local under `vite dev`), retrying transient failures. Every email is rate limited per recipient, per IP and app-wide before it is queued (`apps/web/src/server/email/limits.ts`).

### Enable Loops in production

Verify your sending domain in Loops. Publish six transactional emails with their own subjects, senders and content. Loops renders these hosted templates. SES and Mailtrap use the React Email versions.

| Template | Data variables |
| --- | --- |
| welcome | name, dashboardUrl |
| workspace-invite | workspaceName, inviterName, role, inviteUrl, expiresAt |
| member-joined | recipientName (optional), memberName, workspaceName, role, workspaceUrl |
| email-verification | name, verifyUrl, expiresIn |
| password-reset | name, resetUrl, expiresIn |
| security-alert | name, event, device, location, occurredAt, securityUrl |

All templates also receive `baseUrl` and `logoUrl`. Use the corresponding URL variable for each action button.

From `apps/web`, run `bunx wrangler secret put LOOPS_API_KEY` and enter the key at the prompt. Set `LOOPS_TRANSACTIONAL_IDS` as a JSON object in the Worker’s production variables. Replace each empty string with its published transactional ID.

```json
{
  "LOOPS_TRANSACTIONAL_IDS": {
    "welcome": "",
    "workspace-invite": "",
    "member-joined": "",
    "email-verification": "",
    "password-reset": "",
    "security-alert": ""
  }
}
```

Loops takes priority once the key and all six IDs are present. To switch back to SES, remove the ID mapping and redeploy with the SES settings intact. The workflow retries transient failures with the same idempotency key. It never switches providers after a failed send within an attempt.

### Weekly analytics digest

Workspace owners can turn the digest on or off under **Settings → General → Email notifications**. It starts on for new and existing workspaces. The Monday 09:00 UTC schedule queues a digest for verified owners of enabled workspaces with clicks in the previous complete UTC week.

For Loops, publish the weekly analytics digest template and add its ID as `weekly-analytics-digest` in `LOOPS_TRANSACTIONAL_IDS`. The template receives `workspaceName`, `period`, `clicks`, `previousClicks`, `comparison`, `peakSummary`, `chartRows` (padded monochrome and accent sections for each chart row), `chartLabels`, `chartCounts`, `earlyWeek`, `lateWeek`, `topLinks` (an array of `{ title, clicks }`), `analyticsUrl`, `settingsUrl`, `baseUrl`, and `logoUrl`. Existing transactional email continues to work before that ID is set. The weekly schedule skips queuing digests when the Loops key exists but the digest ID is missing.

### Import the React digest into Loops

From this package, run `bun scripts/export-weekly-digest.ts > /tmp/openlink-weekly-digest.mjml`. Import that file into a new transactional draft using **Bring your own MJML**. The export uses the React layout with Loops variables for the numbers, bar dimensions, colors, link rows and destinations. The provider includes both the existing editor fields and the MJML variables during migration.

Before switching the weekly template ID, preview a zero day, tied peaks and a workspace with one link. Verify that Loops substitutes variables in inline styles and height attributes, hides unused rows and preserves dashboard links. Publish only after checking an inbox preview.
