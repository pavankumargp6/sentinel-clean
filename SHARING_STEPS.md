# Steps to "Start Sharing Your App" — Produce Install Link

> **Prerequisites:** Forge CLI authenticated (`forge login`), target Atlassian site URL known.

---

## Method 1: CLI Install with Link Output (Recommended)

```bash
cd ~/sentinel-clean

# 1. Verify local checks pass
npm test
npm run lint
node --check src/index.js src/benchmark.js src/fixtures.js src/deterministicHypotheses.js src/demoHypotheses.js src/postmortem.js src/confluenceFormat.js
git diff --check

# 2. Deploy to development environment
forge deploy --non-interactive -e development

# 3. Install with upgrade (major version due to new Confluence scopes)
# This command outputs the installation URL. Repeat for --product confluence.
forge install --upgrade --site https://your-site.atlassian.net --product jira --environment development --non-interactive --confirm-scopes
```

**Expected Output:**
```
Installing sentinel-clean in development environment...
✔ App installed successfully
Installation URL: https://your-site.atlassian.net/plugins/servlet/ac/ari:cloud:ecosystem::app/58f3aa11-4304-478a-b553-fd400d59ace0/sentinel-clean-global-page
```

**Copy the Installation URL** — this is your shareable link.

---

## Method 2: Forge Console Share Button (Easiest for Non-CLI Users)

1. Go to https://forge.atlassian.com
2. Select your app: **sentinel-clean** (App ID: `ari:cloud:ecosystem::app/58f3aa11-4304-478a-b553-fd400d59ace0`)
3. Navigate to **Environments** → **Development**
4. Click **"Share"** button
5. Copy the generated link (format: `https://forge.atlassian.com/install/<APP_ID>/<ENV_ID>`)

---

## Method 3: Direct App URL (After Install)

Once installed on a site, the app is accessible at:

```
https://<YOUR_SITE>.atlassian.net/plugins/servlet/ac/<APP_KEY>/sentinel-clean-global-page
```

Where `<APP_KEY>` is the app key from `manifest.yml` → `app.id` (the ARI).

For this app:
```
https://<YOUR_SITE>.atlassian.net/plugins/servlet/ac/ari:cloud:ecosystem::app/58f3aa11-4304-478a-b553-fd400d59ace0/sentinel-clean-global-page
```

---

## Verification After Sharing

Send the link to a colleague. They should:

1. Click the link → lands on Jira with Sentinel app open
2. See **onboarding message**: "Welcome to Sentinel... Click Load demo scenario"
3. Click **Load demo scenario** → 6 facts appear in Evidence tab
4. Click **Run Hypothesis Engine** → hypotheses are scored
5. Complete the demo flow

---

## Scope Upgrade Note

Because the manifest includes Confluence page/space scopes (`read:page:confluence`, `read:space:confluence`, `write:page:confluence`), **every install/upgrade requires user consent**:

```
This app wants to:
• Read Confluence pages and spaces
• Create Confluence pages
• Read Jira work
• Read Teamwork Graph
• Access app storage
```

The `forge install --upgrade` command handles this. If sharing via Forge Console "Share" link, the recipient will see the consent screen.

---

## Troubleshooting

| Issue | Fix |
|-------|-----|
| "App not found" after install | Wait 30s for propagation; refresh Jira |
| "Scope upgrade required" | Run `forge install --upgrade` again |
| Link opens blank page | Check app ID matches `manifest.yml` → `app.id` |
| "Not licensed for Rovo" | Rovo agent requires Rovo-enabled site; core app works without |

---

## Sharing for Codegeist Judging

For the submission, provide **one of**:

1. **Forge Console Share Link** (preferred) — works for any Atlassian account
2. **Direct Install URL** — requires judge to have site access
3. **Video Demo Link** — if live install not possible

**Include in Devpost:**
- Share link (Method 2 output)
- Test credentials (if using a shared test site)
- Note: "Requires `write:page:confluence` scope upgrade on first install"

---

## Quick Reference Card

| Command | Purpose |
|---------|---------|
| `forge deploy --non-interactive -e development` | Deploy code changes |
| `forge install --upgrade --site <URL> --product jira --environment development` | Install/upgrade with link output |
| `forge install --upgrade` | Interactive install (prompts for site) |
| Forge Console → Share | Generate link without CLI |
| `https://<site>/plugins/servlet/ac/<APP_KEY>/sentinel-clean-global-page` | Direct app URL |