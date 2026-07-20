# Autopilot Agent

Release Assurance Autopilot helps software teams verify a change from request to evidence and release recommendation, with a strict human-in-the-loop requirement for risky actions.

![System Overview](./public/sys.png)

## Why was this project created?

Software development teams often spend a significant amount of time manually verifying changes (Pull Requests, Issues) before releasing them to production. Hidden risks, missing test evidence (logs, tests), or overlooked safety policies can lead to severe consequences.

Autopilot Agent solves this problem by providing an automated workflow to collect test evidence, assess risks, and produce release recommendations. The system helps Software Engineers, Release Managers, and QA Engineers make faster, more accurate, and safer decisions. Most importantly, the system **never automatically executes** risky actions; it always pauses to request human approval (Human-in-the-loop).

## System Architecture

```mermaid
flowchart LR
  Judge[Judge Browser] --> Next[Next.js App]
  Next --> Agent[Release Assurance Agent]
  Agent --> Qwen[Qwen Model Studio]
  Agent --> GitHub[GitHub Issues and Pull Requests]
  Agent --> Workspace[Temporary Test Workspace]
  Workspace --> Playwright[Playwright Regression Check]
  Playwright --> OSS[Alibaba OSS Evidence Store]
  Agent --> SLS[Alibaba SLS Logs]
  ACR[Alibaba ACR Image] --> FC3[Alibaba FC3 Backend]
  FC3 --> Agent
  OSS --> Evidence[Evidence Ledger]
  SLS --> Evidence
  Evidence --> Next
```

The system is designed with a flexible architecture comprising:
- **Frontend/Backend**: A Next.js application that manages the user interface and orchestrates the workflow.
- **Agent Reasoning**: Utilizes an AI model (Qwen Model Studio) to analyze evidence and make decisions.
- **Cloud Infrastructure (Alibaba Cloud)**: The backend can be deployed on Function Compute (FC3), using Object Storage Service (OSS) to store evidence, and Simple Log Service (SLS) to monitor the system.
- **Test Workspace**: Integrates with Playwright to run automated regression checks.

## Quickstart

You can run the system locally via a "safe fallback demo" mode. This mode uses sample configurations that do not require actual connections to cloud services, allowing you to easily experience the workflow.

**Setup & Verification:**
```bash
# Install required dependencies
pnpm install

# Copy the environment file (uses empty default values for cloud)
cp .env.example .env.local

# Run verification checks
pnpm verify:phase0
pnpm verify:phase1
pnpm secret:scan
pnpm lint

# Start the application
pnpm dev
```

Once the application is running, you can access it in your browser. Use the top navigation bar to switch between:
- **🛒 Reference Shop**: The main store demo page.
- **🛡️ Assurance Dashboard**: Manage Assurance Runs, view automatically collected evidence, and Approve/Reject recommendations.

## Updates During Submission Period (After May 26)

This project was built and significantly evolved during the submission period to automate release assurance workflows. Key updates include: creating the Next.js `Assurance Dashboard`, integrating **Qwen Model Studio** for automated evidence analysis and risk assessment, implementing the `Human-in-the-loop` approval gate, and setting up infrastructure integrations with **Alibaba Cloud (OSS, SLS, FC3)** and Playwright regression checks.

## Author

This project was developed by **devonxjz**.

---
*Note: This is a Minimum Viable Product (MVP). The system is designed with a safety boundary and requires human approval for any action that mutates environment state.*
