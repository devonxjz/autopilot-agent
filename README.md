# Autopilot Agent

Release Assurance Autopilot giúp đội phần mềm kiểm chứng một thay đổi từ yêu cầu đến bằng chứng và khuyến nghị phát hành, với human-in-the-loop tại các hành động rủi ro.

## Business Problem & Target User

Đội ngũ phát triển phần mềm thường mất nhiều thời gian để kiểm tra thủ công các thay đổi trước khi phát hành. Autopilot Agent giải quyết vấn đề này bằng cách cung cấp một luồng công việc (workflow) tự động hóa để thu thập bằng chứng, đánh giá rủi ro, và đưa ra khuyến nghị, giúp các kỹ sư và người quản lý phát hành ra quyết định nhanh chóng và an toàn hơn.

**Target User**: Software Engineers, Release Managers, QA Engineers.

**End-to-End Workflow**:
1. Nhận yêu cầu và các thay đổi (PR, issue).
2. Chạy kiểm chứng và thu thập bằng chứng (tests, logs).
3. Đánh giá rủi ro thông qua mô hình ngôn ngữ (Qwen).
4. Tạm dừng để yêu cầu sự phê duyệt từ con người đối với các hành động rủi ro.
5. Thực thi các thay đổi hoặc từ chối dựa trên phê duyệt.

**Key Differentiators & Safety Boundary**:
- **Human-in-the-loop**: Hệ thống không tự động thực thi các thay đổi ảnh hưởng đến môi trường thực (production) mà luôn yêu cầu sự đồng ý từ con người.
- **Deterministic Fallback**: Hoạt động đáng tin cậy cả khi không có kết nối với mô hình AI thông qua chế độ fallback an toàn.

**Limitations**:
Đây là phiên bản MVP (Minimum Viable Product). Hệ thống chưa sẵn sàng cho môi trường production và không hỗ trợ thực thi tự động toàn phần mà không có sự giám sát.

## Architecture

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

## Local Setup & Safe Fallback Demo

Hệ thống có thể chạy cục bộ với chế độ "safe fallback demo", sử dụng cấu hình mẫu không cần kết nối thực tế tới các dịch vụ đám mây.

```bash
pnpm install
cp .env.example .env.local
pnpm verify:phase0
pnpm verify:phase1
pnpm secret:scan
pnpm lint
pnpm dev
```

**Lưu ý**: Đối với "safe fallback demo", hãy sử dụng các giá trị trống hoặc mặc định trong `.env.local` cho cấu hình đám mây. Chế độ này sẽ mô phỏng phản hồi từ AI và các dịch vụ bên ngoài, được đánh dấu rõ ràng là "fallback".

## Alibaba Cloud & Qwen Integration

Phiên bản đầy đủ triển khai backend trên Alibaba Cloud (FC3) và sử dụng Qwen cho Agent Reasoning. Quá trình triển khai bao gồm:
- **FC3 (Function Compute)**: Chạy ứng dụng backend từ Docker image lưu trữ trên ACR.
- **OSS (Object Storage Service)**: Lưu trữ các bằng chứng (evidence) và checkpoint.
- **SLS (Simple Log Service)**: Ghi log và theo dõi các sự kiện của Agent.
- **Qwen Gateway**: Giao tiếp bảo mật với Qwen Model Studio thông qua API Key.

*(Lưu ý: Không lưu trữ hoặc commit bất kỳ khóa bí mật, account id, hay token nào lên repository. Tất cả cấu hình được quản lý qua biến môi trường).*

## Project References

- [Project overview và lộ trình xây dựng](./PROJECT_OVERVIEW.md)
- [Ngôn ngữ domain](./CONTEXT.md)
- [Live Demo & Proof (Phase 1)](./docs/proof/phase1/)
- [Demo Video](./docs/proof/video-link.md)
- [License](./LICENSE)

## Phase 0

Phase 0 freezes the MVP contract and public repository baseline for issue #3.

- [Frozen demo contract](./docs/demo-contract.md)
- [Architecture and proof checklist](./docs/architecture-proof-checklist.md)
- [Secret rules](./docs/secret-rules.md)
- [Alibaba FC3 deployment runbook](./docs/fc3-deployment.md)
- Required credential names are documented in [`.env.example`](./.env.example)

The judge-visible demo scenario is Reference Shop release evidence pack `RAS-VN-0B6S0`.

## Phase 1

Phase 1 gates the Reference Shop deterministic fixture and live cloud foundation for issue #17.

- [Reference journey proof](./docs/proof/phase1/reference-journeys.md)
- [Qwen gateway capture template](./docs/proof/phase1/qwen-gateway-proof.md)
- [Alibaba Cloud capture template](./docs/proof/phase1/alibaba-cloud-proof.md)
- [Health capture template](./docs/proof/phase1/health-proof.md)
- [Gate comment draft](./docs/proof/phase1/gate-comment.md)

Run the local Phase 1 evidence check before linking the gate comment:

```bash
pnpm verify:phase1
pnpm verify:phase1:live:qwen
```

## Issue 16 Proof

The backend exposes `GET /api/proof/health` to report OSS/SLS readiness, emit a correlated `proof.health` log event, and surface the incoming Function Compute request ID without returning secrets.

- [OSS/SLS proof and retention procedure](./docs/proof/issue-16/alibaba-oss-sls-retention.md)

Run the static proof check locally:

```bash
pnpm verify:issue16
```

Run the live OSS and SLS proof only in an Alibaba-configured environment:

```bash
pnpm verify:issue16 -- --live --live-sls
```

## Assurance Run Checkpoints

Issue #18 adds the minimum typed Assurance Run contracts and resumable checkpoint storage.
The default checkpoint implementation writes JSON objects under an OSS-style prefix:

```text
oss/runs/<runId>/checkpoints/latest.json
oss/runs/<runId>/checkpoints/<version>.json
oss/runs/<runId>/events/<sequence>-<eventId>.json
oss/runs/<runId>/read-model.json
```

This works without a cloud bucket by using `FileCheckpointStore` against local disk.

Run the issue #18 verification locally:

```bash
pnpm verify:issue18
```

## GitHub PR Change Ingestion

Issue #19 adds a server-side GitHub Pull Request ingestion path that validates supported repository URLs, resolves immutable PR metadata, stores a sanitized Change snapshot, and checks out the exact head commit in a unique temporary workspace. The GitHub token remains a server-side input and is not included in the Change snapshot.

Run the issue #19 verification locally:

```bash
pnpm verify:issue19
```
