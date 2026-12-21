# Sentinel privacy notice

Sentinel is an independent Codegeist 2026 evaluation prototype. Use non-confidential test data only. Support: https://github.com/pavankumargp6/sentinel-clean

Sentinel reads authorized Jira issues and Confluence runbooks when requested. Imported content and source metadata, the evidence ledger, hypothesis results, remediation proposals, and audit records are stored in installation-scoped Atlassian Forge storage. Audit records may include the reviewer's Atlassian account ID, decision, timestamp, evidence references, confidence score, and notes. Imported text may contain personal information. The ledger is shared within the app installation, not private per user.

Connected-work queries use Jira and Teamwork Graph APIs. Sentinel's deterministic engine does not call Forge LLMs or external model APIs. Optional Rovo/MCP tools can return ledger and stored-run context to the invoking agent/client. A user-requested Confluence postmortem publish may include audit decision details. Forge diagnostic logs may contain error information.

Records may persist while installed. Demo reset clears seeded data and the current run/proposal, but preserves imported evidence and audit history. Site administrators may uninstall the app; Atlassian retention rules apply: https://developer.atlassian.com/platform/forge/storage-reference/hosted-storage-data-lifecycle/

Contact the repository maintainer or your site administrator for privacy questions or requests. Never post private data or credentials in public GitHub issues. Atlassian's privacy policy governs its platform: https://www.atlassian.com/legal/privacy-policy
