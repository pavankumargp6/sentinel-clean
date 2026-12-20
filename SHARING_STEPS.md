# Judge installation — production Forge distribution

An installed Jira page URL is not a judge-installation link. Use Forge's production distribution workflow, not a development-environment install command as a sharing mechanism.

Official reference: https://developer.atlassian.com/platform/forge/distribute-your-apps/

## Verify and deploy

Run in the Sentinel repository using your existing Forge CLI account. Never commit an API token or include it in Devpost or screenshots.

```bash
npm ci
npm test
npm run lint
forge lint
forge deploy --non-interactive -e production
```

Review scope upgrades or other deployment prompts. Both seeded and imported evidence use the deterministic rule engine; this app makes no Forge LLM API calls.

## Create the installation link

1. Open the [Atlassian developer console](https://developer.atlassian.com/console/myapps/).
2. Select the existing **sentinel-clean** app; verify its ID matches `manifest.yml`.
3. Open **Distribution** → **Distribution controls** → **Edit**.
4. Select **Sharing** (not Sharing within organization), complete required app details and save.
5. Choose the Jira and Confluence products that the judge must have installed. The user must be an administrator of their target Atlassian site.
6. Copy the generated **installation link** from the console. Do not guess a URL.
7. Install through that link on a separate authorized test site; verify the app appears in Jira and the demo starts with an empty ledger. Keep the site free of confidential data.
8. Provide that link, the required products, first-run instructions, and the public video URL in Devpost. Do not share login credentials publicly.

If the app already has a Marketplace license or is submitted for listing, installation-link sharing may be unavailable. Do not pursue the Marketplace bonus at the expense of mandatory judge access.

## Judge quick start

After installing Sentinel on Jira and Confluence, open Sentinel from Jira's Apps menu. On the Incident tab, click **Load demo scenario**. Open Evidence, run the Hypothesis Engine, request a Proposal, approve or reject it, then generate a Postmortem. This is a labelled simulated incident and requires no external test data. Use **Reset demo data** to remove only seeded demo facts; imported evidence and audit history remain.

For connected context, enter a Jira issue key in **Teamwork Graph — incident dependencies**. Use a test issue with parent/blocking/linked work items. A successful empty result may reflect indexing or visibility constraints; a nonempty live result is needed for a convincing Graph bonus demo.

Use a permitted Confluence test space to publish a postmortem. All demo material and any mixed demo/imported analysis must be identified as a simulation. Record actual outcomes in `RELEASE_CHECKLIST.md`.
