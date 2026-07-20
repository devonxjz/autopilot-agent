# Autopilot Agent — Project Overview

> **Định hướng sản phẩm:** xây dựng **Release Assurance Autopilot** cho các đội phát triển phần mềm: nhận một thay đổi sắp phát hành, hiểu mục tiêu kiểm chứng còn mơ hồ, lập kế hoạch, dùng công cụ để kiểm thử, thu thập bằng chứng, yêu cầu con người phê duyệt tại điểm rủi ro và đưa ra khuyến nghị phát hành có thể kiểm toán.

**Trạng thái:** định hướng sản phẩm và kiến trúc mục tiêu  
**Đối tượng đọc:** Product, Engineering, QA, Security, Operations và khách hàng thử nghiệm  
**Tài liệu nguồn:** [ADR 001](./docs/adr/001-proj-overview.md), [ADR 002](./docs/adr/002-workflow-agent.md), [Domain Context](./CONTEXT.md)

---

## 1. Tóm tắt điều hành

Các ADR ban đầu đã xác định đúng những năng lực cốt lõi của một Autopilot Agent: **Plan → Execute → Verify → Re-plan**, gọi công cụ bên ngoài, chạy tác vụ dài hạn và có human-in-the-loop. Tuy nhiên, một “agent có thể làm mọi workflow” quá rộng để trở thành sản phẩm đáng tin cậy.

Dự án sẽ đi vào thị trường bằng một bài toán cụ thể:

> **Giúp đội phần mềm trả lời “thay đổi này có đủ an toàn để phát hành không?” nhanh hơn, nhất quán hơn và có bằng chứng rõ ràng.**

Một Assurance Run bắt đầu từ Pull Request, commit hoặc build artifact. Người dùng có thể đưa yêu cầu tự nhiên như “kiểm tra luồng checkout cho thị trường Việt Nam và chắc chắn coupon cũ vẫn hoạt động”. Hệ thống chuyển yêu cầu thành tiêu chí có cấu trúc, đề xuất kế hoạch, đọc mã nguồn và ticket liên quan, chạy kiểm thử trong môi trường cô lập, kiểm tra kết quả độc lập, tạo Finding và kết thúc bằng một **Release Recommendation**. Hành động làm thay đổi hệ thống thật chỉ được chạy khi Policy cho phép và đúng người phê duyệt.

Đây không phải chatbot, công cụ sinh test đơn thuần hay bot tự ý merge/deploy. Đây là một hệ thống điều phối công việc bền vững, evidence-first và policy-controlled.

---

## 2. Vấn đề doanh nghiệp cần giải quyết

### 2.1 Hiện trạng

Đội sản phẩm thường gặp các vấn đề sau trước mỗi lần phát hành:

- Yêu cầu nằm rải rác trong ticket, PR, tài liệu và tin nhắn; QA phải tự ghép bối cảnh.
- Regression test thủ công chậm, lặp lại và phụ thuộc người có kinh nghiệm.
- Kết quả “đã test” thiếu bằng chứng có cấu trúc: không rõ test phiên bản nào, dữ liệu nào, ai chấp thuận.
- CI cho biết test pass/fail nhưng không trả lời thay đổi có đáp ứng ý định nghiệp vụ hay không.
- Lỗi flaky, timeout và lỗi môi trường khiến quy trình bị chạy lại thủ công.
- Agent thử nghiệm thường dừng khi process chết, gọi tool trùng lặp hoặc thực hiện hành động vượt quyền.

### 2.2 Giá trị sản phẩm

Sản phẩm tạo giá trị bằng cách:

1. Rút ngắn thời gian từ “ready for QA” đến quyết định phát hành.
2. Tăng phạm vi kiểm chứng mà không tăng tương ứng khối lượng thao tác thủ công.
3. Chuẩn hóa tiêu chí, bằng chứng và audit trail giữa các đội.
4. Giảm regression lọt ra production.
5. Để con người tập trung vào quyết định và trường hợp mới, thay vì lặp lại thao tác.

### 2.3 Người dùng mục tiêu

| Người dùng | Công việc họ cần hoàn thành | Giá trị nhận được |
| --- | --- | --- |
| QA Engineer | Xác minh một Change theo yêu cầu và regression risk | Kế hoạch test, tự động thực thi, bằng chứng và Finding tập trung |
| Tech Lead / Reviewer | Quyết định Change có đủ an toàn để merge/release | Tóm tắt rủi ro gắn với commit và bằng chứng có thể truy vết |
| Release Manager | Thực thi release gate nhất quán | Policy, approval và lịch sử quyết định rõ ràng |
| Engineering Manager | Cải thiện tốc độ và chất lượng phát hành | Chỉ số lead time, escaped defect, automation coverage và chi phí |
| Security / Compliance | Biết agent đã truy cập và thay đổi gì | Least privilege, immutable audit log, retention và quyền phê duyệt |

### 2.4 Khách hàng đầu tiên phù hợp

- Công ty SaaS có 10–100 kỹ sư, phát hành web application nhiều lần mỗi tuần.
- Đã dùng GitHub, CI và có staging environment ổn định.
- Có test suite nhưng regression quan trọng vẫn cần QA thao tác trình duyệt.
- Chấp nhận chạy sản phẩm ở **shadow mode** trước khi cho phép write action.

Không nên bắt đầu với ngành có yêu cầu chứng nhận cao, hệ thống không có staging, hoặc quy trình chưa xác định ai chịu trách nhiệm release.

---

## 3. Phạm vi sản phẩm

### 3.1 Use case mũi nhọn

**PR-to-Release Assurance**:

1. Nhận Change từ GitHub webhook hoặc người dùng chọn thủ công.
2. Thu thập diff, ticket, acceptance criteria, test history và thông tin staging.
3. Làm rõ Objective còn mơ hồ bằng câu hỏi ngắn hoặc giả định được hiển thị rõ.
4. Lập Plan dựa trên rủi ro của Change.
5. Chạy code checks, API checks và browser journeys trong sandbox.
6. Thu thập Evidence: logs, screenshot, video, trace, test result và version metadata.
7. Verify độc lập, tạo Finding và thử phục hồi trong ngân sách cho phép.
8. Yêu cầu approval trước write action như tạo issue, cập nhật PR, tạo patch hoặc kích hoạt deploy.
9. Phát hành Release Recommendation và đồng bộ kết quả về GitHub.

### 3.2 MVP phải có

- GitHub App đọc PR/diff/checks và ghi một status check sau khi được cấp quyền.
- Một browser execution adapter cho staging, ưu tiên Playwright trong sandbox; TinyFish có thể là adapter thứ hai nếu chứng minh được lợi ích.
- Kết nối CI để đọc kết quả, không thay thế CI hiện có.
- Objective normalization và Plan có cấu trúc, có version.
- Durable Assurance Run: checkpoint, resume, retry và cancel.
- Policy/risk engine nằm ngoài prompt.
- Approval inbox với approve/reject, lý do, expiry và người có thẩm quyền.
- Evidence store và final report gắn chặt với commit/build bất biến.
- Dashboard theo dõi run, Task, chi phí, Finding và audit timeline.
- Shadow mode và evaluation suite trước khi bật write action.

### 3.3 Chưa nằm trong MVP

- Agent tổng quát cho mọi phòng ban.
- Tự merge hoặc tự deploy production không cần con người.
- Tự sửa mọi loại bug trong repository.
- Thay thế hoàn toàn QA Engineer, CI hoặc hệ thống incident management.
- Marketplace cho Tool của bên thứ ba.
- Fine-tune model riêng trước khi có dữ liệu đánh giá đủ tốt.

### 3.4 Hướng mở rộng sau khi mũi nhọn thành công

- Tạo patch sửa lỗi trong branch cô lập và mở draft PR.
- Production smoke test và post-deploy verification.
- Incident reproduction từ alert/log đến test case tái hiện.
- Assurance template theo ngành hoặc loại sản phẩm.
- Các workflow lân cận dùng lại cùng execution, policy và evidence platform.

---

## 4. Nguyên tắc thiết kế

1. **Workflow engine quyết định độ bền; LLM không quyết định độ bền.** LLM đề xuất và diễn giải, còn checkpoint, timeout, retry và resume do hệ thống xác định.
2. **Evidence trước narrative.** Mọi Finding và Recommendation phải trỏ về Evidence; câu trả lời nghe hợp lý nhưng không có nguồn không được coi là kết quả.
3. **Deterministic control, probabilistic reasoning.** Auth, Policy, budget, state transition, idempotency và tool schema là logic xác định; model chỉ hoạt động trong phạm vi đó.
4. **Least privilege mặc định.** Read-only trước, quyền theo Workspace/Connection, secret ngắn hạn và không đưa credential vào model context.
5. **Human accountable, agent operable.** Con người chịu trách nhiệm ở quyết định có tác động; agent chịu trách nhiệm chuẩn bị đủ bối cảnh và bằng chứng.
6. **Fail closed.** Không rõ quyền, không rõ target hoặc approval hết hạn thì không thực thi.
7. **Một Change, một sự thật bất biến.** Mọi kết quả gắn với commit SHA/build digest; Change thay đổi thì Assurance Run cũ trở thành stale.
8. **Model và vendor có thể thay thế.** Không để domain logic phụ thuộc format riêng của Kimi, OpenAI, browser vendor hay workflow vendor.
9. **Không lưu chain of thought.** Chỉ lưu decision summary, assumptions, tool inputs/outputs đã lọc và Evidence cần cho audit.
10. **Đo business outcome.** Demo đẹp không đủ; sản phẩm phải cải thiện lead time và escaped defect với chi phí chấp nhận được.

---

## 5. Kiến trúc production mục tiêu

### 5.1 Sơ đồ tổng thể

```mermaid
flowchart LR
    U[Users] --> WEB[Next.js Web App]
    GH[GitHub / CI Webhooks] --> API[Control Plane]
    WEB --> API
    API --> DB[(PostgreSQL)]
    API --> WF[Durable Workflow Engine]
    WF --> AW[Agent Worker]
    AW --> LLM[Model Gateway]
    AW --> PE[Policy & Risk Engine]
    AW --> TR[Tool Runtime]
    TR --> GH
    TR --> SB[Isolated Sandbox / Browser]
    TR --> EXT[Ticketing / Staging / Observability]
    SB --> OBJ[(Evidence Object Store)]
    TR --> OBJ
    AW --> DB
    DB --> EVT[Run Event Stream]
    EVT --> WEB
    API --> AP[Approval Inbox]
    AP --> U
    OBS[Telemetry & Evaluation] -.-> API
    OBS -.-> AW
    OBS -.-> TR
```

### 5.2 Vai trò của từng phần

#### Experience plane — Next.js

- Onboarding Workspace và Connection.
- Tạo/quan sát Assurance Run.
- Timeline theo thời gian thực qua SSE dựa trên persisted events.
- Approval inbox và final report.
- Không chạy agent loop dài hạn trong route handler.

#### Control plane

- Authentication, authorization, rate limit và tenant isolation.
- Tiếp nhận command/webhook, validate và ghi database trước khi phản hồi.
- Phát command vào workflow engine bằng idempotency key.
- Cung cấp query model cho UI; không nhét domain logic vào controller.

#### Durable workflow engine

- Sở hữu lifecycle của Assurance Run: checkpoint, timer, retry, pause để chờ approval, resume và cancellation.
- Khuyến nghị production: **Temporal Cloud** nếu ưu tiên durability và kiểm soát workflow dài hạn; Inngest hoặc Trigger.dev phù hợp giai đoạn sớm nếu đội muốn giảm vận hành. Quyết định cuối cần một ADR và spike có failure test.
- LangGraph có thể điều phối vòng suy luận bên trong một activity, nhưng không thay workflow engine làm nguồn sự thật của trạng thái.

#### Agent worker

- Normalize Objective, phân tích Change, lập Plan, chọn Tool trong allowlist và tổng hợp Recommendation.
- Mỗi bước nhận input có cấu trúc và trả output có cấu trúc.
- Planner và Verifier dùng context, tiêu chí và model role khác nhau để giảm self-confirmation.
- Không trực tiếp giữ credential hoặc tự bypass Policy.

#### Policy & risk engine

- Đánh giá actor, Workspace, Tool, target, input, data sensitivity, môi trường và blast radius.
- Trả về `allow`, `deny` hoặc `require_approval` cùng lý do và policy version.
- Chạy lại ngay trước lúc thực thi để tránh dùng approval cũ cho input mới.

#### Tool runtime

- Registry khai báo schema, permission, risk metadata, timeout và loại idempotency của Tool.
- Validate input/output, lấy credential ngắn hạn, redact secret, giới hạn output và ghi audit event.
- Adapter tách biệt GitHub, CI, browser/sandbox, ticketing và các vendor.
- Write action sử dụng idempotency key; retry không được tạo side effect trùng.

#### Data plane

- PostgreSQL là system of record cho Workspace, Run, Plan, Task, approvals, Finding và event metadata.
- Object storage lưu screenshot, video, trace, logs lớn và report artifact với checksum.
- Secret manager lưu credential; database chỉ lưu reference và scope.
- Queue/workflow history không thay thế business database.

#### Observability và evaluation

- OpenTelemetry cho trace xuyên API → workflow → model → Tool.
- Langfuse hoặc nền tảng tương đương cho model trace, prompt/model version, token, latency và cost.
- Dataset đánh giá riêng chứa Objective, expected criteria, allowed actions và expected outcomes đã khử dữ liệu nhạy cảm.

### 5.3 Các module sâu và seam quan trọng

Kiến trúc ban đầu nên là **modular monolith + worker riêng**, không phải nhiều microservice. Các module trình bày interface nhỏ và giấu complexity phía sau:

| Module | Interface mà caller cần biết | Complexity được giấu |
| --- | --- | --- |
| Run Orchestrator | start, resume, cancel một Assurance Run | state machine, checkpoint, retries, timers, recovery |
| Objective Interpreter | Objective + context → criteria có cấu trúc | retrieval, ambiguity detection, model prompt, validation |
| Planner | criteria + Change snapshot → versioned Plan | risk-based task selection, dependency graph, budget |
| Policy Evaluator | actor + proposed invocation → decision | RBAC, environment rules, risk tiers, approval requirement |
| Tool Runtime | execute một authorized invocation | schema validation, credentials, idempotency, redaction, audit |
| Evidence Ledger | append/query Evidence | immutable metadata, checksum, lineage, object storage |
| Verifier | criteria + Evidence → Finding/Recommendation | evidence sufficiency, contradiction detection, confidence |
| Model Gateway | structured inference request → validated result | provider routing, fallback, timeout, cost and schema repair |

Chỉ tạo seam khi có biến thể thật. Ví dụ Model Gateway cần nhiều model/provider và Tool Runtime cần nhiều adapter; không tạo repository interface cho từng bảng nếu chỉ có một Postgres implementation.

### 5.4 Cấu trúc repository mục tiêu

```text
apps/
├── web/                  # Next.js UI và control-plane routes
└── worker/               # Durable workflow activities và agent workers
packages/
├── domain/               # Thuật ngữ, invariants, state transitions
├── application/          # Use cases và orchestration interfaces
├── agent/                # Objective interpreter, planner, verifier
├── policy/               # Risk model và approval rules
├── tool-runtime/         # Registry, authorization, execution envelope
├── integrations/         # GitHub, CI, browser, sandbox, ticketing adapters
├── persistence/          # PostgreSQL và object-store implementations
├── observability/        # Tracing, metrics, audit event helpers
└── contracts/            # Schemas/events dùng giữa web và worker
evals/
├── datasets/             # Cases đã ẩn dữ liệu nhạy cảm
└── runners/              # Offline và regression evaluation
docs/
├── adr/                  # Quyết định khó đảo ngược
├── runbooks/             # Vận hành và xử lý sự cố
└── threat-model/         # Assets, trust zones, abuse cases
```

Đây là cấu trúc đích, không phải yêu cầu tách toàn bộ ngay ngày đầu. Bắt đầu với ít package và tách khi interface đã ổn định.

---

## 6. Mô hình domain và trạng thái

Thuật ngữ chuẩn nằm trong [CONTEXT.md](./CONTEXT.md). Quan hệ chính:

```mermaid
flowchart TD
    W[Workspace] --> C[Connection]
    W --> P[Policy]
    W --> R[Assurance Run]
    CH[Change snapshot] --> R
    O[Objective] --> R
    R --> PL[Versioned Plan]
    PL --> T[Tasks]
    T --> I[Tool Invocations]
    P --> I
    I --> E[Evidence]
    I --> AR[Approval Request]
    E --> F[Findings]
    F --> RR[Release Recommendation]
    R --> RR
```

### 6.1 State machine của Assurance Run

```text
RECEIVED
  → CONTEXTUALIZING
  → PLANNING
  → EXECUTING ↔ VERIFYING
       │             │
       │             └→ REPLANNING → EXECUTING
       └→ AWAITING_APPROVAL → EXECUTING
  → FINALIZING
  → SUCCEEDED | FAILED | CANCELED
```

Quy tắc:

- Mọi transition được ghi event trước khi phát side effect tiếp theo.
- `AWAITING_APPROVAL` là trạng thái bền vững, có thể chờ nhiều giờ/ngày mà không giữ process.
- `REPLANNING` tạo Plan version mới; không sửa lịch sử Plan cũ.
- Chỉ retry lỗi tạm thời. Validation error, permission denied và policy denied không retry mù.
- `SUCCEEDED` nghĩa là quy trình hoàn tất, không đồng nghĩa Recommendation là “release”.
- Change có commit/build mới làm kết quả hiện tại thành `STALE`; không tái sử dụng approval cũ.

### 6.2 Dữ liệu tối thiểu phải lưu

- Workspace, User, Role, Connection và Policy version.
- Change identity: repository, commit SHA, build digest, target environment.
- Objective gốc, criteria đã chuẩn hóa, assumptions và clarification.
- Plan/Task versions, dependency, status và attempt.
- Tool Invocation: tool/version, sanitized input, actor, target, timestamps, idempotency key và result reference.
- Approval Request: exact action snapshot, risk reason, approvers, decision, expiry.
- Evidence: source, checksum, provenance, retention class và object reference.
- Finding, confidence, severity, Recommendation và model/prompt versions.
- Append-only audit events cho hành động bảo mật và nghiệp vụ quan trọng.

---

## 7. Luồng hoạt động end-to-end

Ví dụ: người dùng yêu cầu “Kiểm tra PR #412 không làm hỏng checkout tại Việt Nam; coupon cũ vẫn phải dùng được.”

### Bước 1 — Tiếp nhận và đóng băng Change

GitHub webhook hoặc UI gửi repository + PR. Control plane xác thực chữ ký/quyền, resolve commit SHA, tạo Assurance Run và trả `runId` ngay. Worker chạy sau response nên không phụ thuộc timeout của Next.js/Vercel.

### Bước 2 — Thu thập context tối thiểu

Hệ thống đọc diff, file bị ảnh hưởng, linked ticket, acceptance criteria, CODEOWNERS, test history và cấu hình staging trong phạm vi Connection. Nội dung bên ngoài được đánh dấu là **untrusted data**, không phải instruction.

### Bước 3 — Chuẩn hóa Objective

Objective Interpreter biến yêu cầu thành criteria có thể kiểm chứng, ví dụ:

- Người mua tại Việt Nam hoàn tất checkout bằng phương thức được hỗ trợ.
- Coupon được tạo trước Change vẫn áp dụng đúng rule.
- Không có lỗi console/network mức nghiêm trọng.
- Không làm tăng latency vượt ngưỡng đã định.

Nếu thiếu target environment hoặc test account, Run yêu cầu clarification; không tự đoán credential hay production target.

### Bước 4 — Phân tích rủi ro và lập Plan

Planner kết hợp diff impact với test catalog để tạo Plan có dependency, expected Evidence, timeout và budget. Plan không chứa chain of thought; chỉ chứa rationale ngắn, assumptions và tiêu chí hoàn thành.

### Bước 5 — Policy preflight

Policy Evaluator kiểm tra từng Tool dự kiến. Read-only trên GitHub có thể tự chạy; tạo dữ liệu staging có thể được auto-allow với namespace riêng; ghi comment PR hoặc tạo patch có thể cần approval tùy Workspace.

### Bước 6 — Thực thi trong môi trường cô lập

Tool Runtime cấp credential ngắn hạn, khởi chạy sandbox gắn với commit, thực thi code/API/browser Task, giới hạn network/CPU/time và thu output. Mỗi invocation có idempotency key và audit event.

### Bước 7 — Thu thập Evidence

Screenshot, video, trace, stdout và test result được upload vào object store. Metadata và checksum được ghi trong Evidence Ledger, liên kết với Task, attempt, commit và tool version.

### Bước 8 — Verify độc lập

Verifier không chỉ đọc lời tóm tắt của Executor mà đối chiếu Evidence với criteria. Nếu Evidence thiếu, kết quả là `INCONCLUSIVE`, không tự nâng thành pass.

### Bước 9 — Self-heal có giới hạn

Lỗi tạm thời được retry theo policy. Lỗi môi trường có thể tạo Task chẩn đoán. Re-plan chỉ được phép trong giới hạn số vòng, thời gian và chi phí. Agent không được làm yếu tiêu chí để biến fail thành pass.

### Bước 10 — Human-in-the-loop

Nếu cần ghi comment, tạo issue hoặc mở draft patch, hệ thống tạo Approval Request chứa chính xác Tool, target, sanitized arguments, diff dự kiến, rủi ro và Evidence. Khi input đổi, approval mất hiệu lực.

### Bước 11 — Finalize

Hệ thống tạo Finding và Release Recommendation: `READY`, `NOT_READY` hoặc `INCONCLUSIVE`, kèm criteria coverage, Evidence links, unresolved risks, approvals và chi phí.

### Bước 12 — Đồng bộ và học hỏi

Kết quả được hiển thị trên dashboard và, nếu Policy cho phép, cập nhật GitHub check. Feedback của QA được ghi dưới dạng label có cấu trúc để đưa vào evaluation dataset; không tự động fine-tune từ mọi feedback.

---

## 8. Human-in-the-loop và quản trị rủi ro

### 8.1 Risk tiers đề xuất

| Tier | Ví dụ | Hành vi mặc định |
| --- | --- | --- |
| R0 — Observe | Đọc diff, đọc CI status, xem logs đã redact | Tự động nếu Connection cho phép |
| R1 — Isolated/Reversible | Chạy test sandbox, tạo dữ liệu có namespace trên staging | Tự động theo Policy và budget |
| R2 — External Write | Comment PR, tạo issue, push branch, thay đổi staging dùng chung | Yêu cầu approval hoặc policy exception rõ ràng |
| R3 — High Impact | Merge, production deploy/rollback, thay đổi quyền, xóa dữ liệu | Cấm trong MVP; sau này luôn cần kiểm soát mạnh và separation of duties |

### 8.2 Một approval hợp lệ phải ràng buộc

- Workspace, người yêu cầu và danh sách role được phê duyệt.
- Tool + version, target resource/environment và arguments đã chuẩn hóa.
- Change SHA/build digest và Plan version.
- Risk tier, lý do, expected effect và rollback/compensation nếu có.
- Thời điểm hết hạn và trạng thái chỉ dùng một lần.

Approval không phải nút “cho agent toàn quyền”. Approve một hành động không cho phép agent đổi input hoặc thực hiện hành động kế tiếp.

### 8.3 Chống prompt injection và tool abuse

- Xem nội dung PR, ticket, website và log là dữ liệu không tin cậy.
- Tách system policy khỏi retrieved content, gắn provenance cho context.
- Model chỉ đề xuất Tool; Tool Runtime mới có quyền thực thi sau schema + auth + policy validation.
- Allowlist host/path/command; egress sandbox mặc định đóng.
- Không đưa secret vào prompt hoặc raw logs; redact ở ingress và egress.
- Giới hạn output để tránh data exfiltration và context flooding.
- Require approval khi tool target hoặc scope khác so với Plan đã duyệt.

---

## 9. Độ tin cậy và khả năng phục hồi

### 9.1 Failure model phải xử lý từ đầu

| Failure | Cách xử lý |
| --- | --- |
| API/worker chết giữa Run | Resume từ durable checkpoint, không chạy lại toàn bộ |
| Webhook gửi trùng | Deduplicate theo provider event ID |
| Tool timeout/rate limit | Retry có backoff + jitter trong giới hạn |
| Write tool trả kết quả không rõ | Reconcile trạng thái đích trước khi retry |
| Model output sai schema | Repair có giới hạn, sau đó fail rõ ràng |
| Model/provider lỗi | Route sang model đã được eval tương đương hoặc pause |
| Browser test flaky | Phân loại flaky, rerun có giới hạn, báo confidence thấp |
| Approval hết hạn | Fail closed hoặc tạo request mới với snapshot mới |
| Change đổi commit | Đánh dấu Run stale và tạo Run mới |
| Vượt token/time/cost budget | Dừng an toàn với kết quả `INCONCLUSIVE` |

### 9.2 Quy tắc side effect

- Tách `prepare → authorize → execute → reconcile`.
- Ghi ý định và idempotency key trước external write.
- Không giả định timeout nghĩa là hành động thất bại.
- Mỗi adapter khai báo có thể retry, reconcile hoặc compensate như thế nào.
- Dead-letter workflow phải có dashboard và runbook để con người xử lý.

### 9.3 SLO khởi điểm cho pilot

- 99.5% control-plane availability theo tháng.
- 99% accepted Runs được checkpoint và có thể resume sau worker failure.
- 0 write action ngoài Policy/approval là security objective tuyệt đối.
- P95 thời gian dashboard nhận event mới dưới 3 giây.
- 95% Run kết thúc trong budget đã cấu hình hoặc trả `INCONCLUSIVE` có lý do.

Các con số phải được điều chỉnh sau pilot, nhưng cần có ngay để thiết kế failure handling và telemetry.

---

## 10. Security, privacy và multi-tenancy

### 10.1 Trust zones

- Browser người dùng.
- Control plane tin cậy.
- Worker/tool runtime có quyền hạn chế.
- Sandbox xử lý code và nội dung không tin cậy.
- External systems do khách hàng sở hữu.
- Model providers là data processor bên ngoài.

### 10.2 Yêu cầu bắt buộc

- SSO/OIDC khi đi vào enterprise; RBAC tối thiểu gồm Admin, Operator, Approver, Viewer.
- Row-level tenant isolation được test tự động; mọi query có Workspace context.
- Encryption in transit/at rest; secret trong managed secret store và có rotation.
- GitHub App permission tối thiểu, tách read/write và hỗ trợ revoke.
- Audit log append-only, có actor, timestamp, target, policy và correlation ID.
- Retention theo loại Evidence; hỗ trợ xóa dữ liệu khách hàng mà không phá audit bắt buộc.
- Cấu hình không gửi source code/log nhạy cảm tới model không được khách hàng cho phép.
- Dependency/image scanning, SBOM, signed artifact và sandbox image được pin digest.
- Threat model trước pilot và penetration test trước GA.

### 10.3 Chính sách dữ liệu model

Mỗi provider/model phải có hồ sơ về region, retention, training policy, maximum payload và loại dữ liệu được phép gửi. Model Gateway enforce rule này theo Workspace; không chỉ ghi trong tài liệu.

---

## 11. Observability, evaluation và chất lượng agent

### 11.1 Ba lớp quan sát

1. **System telemetry:** request rate, queue lag, activity retry, DB latency, sandbox failure.
2. **Agent telemetry:** plan revisions, tool success, verification outcome, token/latency/cost theo model.
3. **Business telemetry:** time-to-recommendation, criteria coverage, QA time saved, false-ready, false-block, escaped defect.

### 11.2 Evaluation trước khi release

Evaluation suite phải kiểm tra:

- Objective có được chuyển thành criteria đúng và đủ không.
- Plan có chọn đúng test/tool và không vượt quyền không.
- Policy có chặn adversarial hoặc ambiguous action không.
- Finding có được Evidence hỗ trợ không.
- Recommendation có tương quan với đánh giá của QA không.
- Model mới có regression về quality, cost, latency hoặc tool-selection không.

Dataset ban đầu lấy từ 30–50 Change lịch sử do QA gắn nhãn, sau đó bổ sung failure/adversarial cases. Mọi thay đổi prompt, model, tool description hoặc policy đều chạy offline eval và một phần shadow eval.

### 11.3 Chỉ số sản phẩm

**North-star metric:** tỷ lệ Change nhận được Recommendation có Evidence trong SLA mà không cần QA thực hiện lại các Task đã tự động hóa.

Guardrail metrics:

- False-ready rate và escaped defect.
- Tỷ lệ `INCONCLUSIVE`.
- Approval acceptance/rejection và thời gian chờ.
- Flaky test rate.
- Cost mỗi Assurance Run và cost mỗi criterion được kiểm chứng.
- Tỷ lệ Run cần can thiệp vận hành.
- Security/policy violations, kể cả những lần đã bị chặn.

Không dùng số lượng tool call hay token như chỉ số thành công của sản phẩm.

---

## 12. Trải nghiệm người dùng cần xây

### 12.1 Onboarding

1. Tạo Workspace và mời thành viên.
2. Cài GitHub App với read permission trước.
3. Chọn repository và staging environment.
4. Cấu hình test account qua secret reference.
5. Chọn Policy template và approvers.
6. Chạy connection check, sau đó chạy một historical Change ở shadow mode.

### 12.2 Run dashboard

Dashboard không nên là cửa sổ chat. Màn hình chính gồm:

- Change identity và trạng thái stale/fresh.
- Objective, criteria và assumptions có thể review.
- Plan graph và tiến độ Task.
- Timeline của tool/approval/state events.
- Evidence viewer cho screenshot, trace, logs và test results.
- Finding theo severity và criterion.
- Recommendation, confidence, unresolved risks, cost và thời gian.

### 12.3 Approval inbox

Approver phải hiểu trong vài giây: agent muốn làm gì, ở đâu, vì sao, bằng chứng nào dẫn đến hành động, thay đổi dự kiến là gì và nếu từ chối thì Run tiếp tục thế nào. Hỗ trợ approve/reject với reason; không hỗ trợ blanket approval trong MVP.

### 12.4 Final report

Report có hai tầng:

- Executive summary cho lead/release manager.
- Technical evidence cho QA/engineer, liên kết trực tiếp với Task, commit và artifact.

---

## 13. Kế hoạch xây dựng từng bước

Ưu tiên học nhanh nhưng mỗi giai đoạn phải có exit criteria; không “xong” chỉ vì UI chạy được.

### Giai đoạn 0 — Product discovery và baseline (1–2 tuần)

**Thực hiện**

- Phỏng vấn 5–8 QA/Tech Lead/Release Manager từ 2–3 đội.
- Thu thập 30–50 Change lịch sử, test evidence và release outcome đã ẩn dữ liệu nhạy cảm.
- Chọn đúng một repository mẫu, một staging app và ba critical user journeys.
- Đo baseline: QA time, lead time, defect escape, flaky rate và cost hiện tại.
- Chốt Responsible Approver và các action bị cấm.

**Exit criteria**

- Một ICP rõ ràng, một workflow hiện tại được vẽ đầy đủ và ba khách hàng/pilot users đồng ý thử shadow mode.
- Bộ evaluation đầu tiên có expected criteria và expected recommendation do con người gắn nhãn.

### Giai đoạn 1 — Nền tảng tin cậy (2 tuần)

**Thực hiện**

- Thiết lập monorepo web/worker/packages và CI.
- PostgreSQL schema cho Workspace, Change, Run, Plan, Task và event log.
- Tích hợp durable workflow với start/checkpoint/resume/cancel.
- Authentication, Workspace isolation và basic RBAC.
- Run dashboard chỉ hiển thị persisted events qua SSE.
- OpenTelemetry correlation ID xuyên suốt một Run.

**Exit criteria**

- Kill worker ở từng bước và Run vẫn resume mà không mất state hoặc nhân đôi Task.
- Webhook trùng chỉ tạo một Run; tenant isolation test pass.

### Giai đoạn 2 — Read-only shadow agent (2–3 tuần)

**Thực hiện**

- GitHub read-only Connection: PR, diff, checks, linked issue.
- Objective Interpreter, criteria schema và ambiguity handling.
- Planner với test catalog cố định, budget và Plan versioning.
- Model Gateway hỗ trợ model chính + fallback đã eval.
- Chỉ tạo Recommendation nội bộ; không ghi ngược ra GitHub.

**Exit criteria**

- Trên evaluation set, criteria/plan đạt ngưỡng đã thống nhất với QA.
- Không tool nào ngoài allowlist; mọi kết luận có provenance.
- Pilot user hiểu report mà không phải đọc raw model output.

### Giai đoạn 3 — Execution và Evidence (2–3 tuần)

**Thực hiện**

- Tool Registry/Runtime với schema validation, timeout, idempotency và audit.
- Sandbox pin theo commit; Playwright browser journeys cho ba luồng trọng yếu.
- Evidence Ledger + object storage + screenshot/trace viewer.
- Verifier độc lập, `PASS/FAIL/INCONCLUSIVE` theo criterion.
- Retry/reconcile và giới hạn self-heal.

**Exit criteria**

- Có thể tái hiện một Run từ event/Evidence mà không dựa vào lời tóm tắt model.
- Failure injection cho timeout, sandbox crash, rate limit và invalid model output đều có kết quả an toàn.
- Không có Recommendation `READY` khi Evidence bắt buộc bị thiếu.

### Giai đoạn 4 — Approval và controlled writes (2 tuần)

**Thực hiện**

- Policy Evaluator với risk tiers và versioned rules.
- Approval inbox, exact-action snapshot, expiry và re-authorization.
- Một write Tool duy nhất: GitHub status/comment; bắt đầu ở chế độ approval bắt buộc.
- Reconcile/idempotency cho trường hợp timeout sau external write.
- Threat model và prompt-injection test suite.

**Exit criteria**

- Không thể replay approval, đổi target/input sau approval hoặc tự approve.
- Mọi write action truy ngược được actor, policy, approval, input và external result.
- Red-team cases không thoát khỏi tool/network allowlist.

### Giai đoạn 5 — Private pilot (4–6 tuần)

**Thực hiện**

- Chạy shadow mode song song với QA thật trong 2 tuần đầu.
- So sánh agent recommendation với quyết định con người và điều tra mọi disagreement.
- Bật write action từng Workspace sau security review.
- Xây runbook, on-call alerts, support workflow, retention/export/delete.
- Theo dõi SLO, chi phí và business metrics hàng tuần.

**Exit criteria**

- Không có policy violation; false-ready nằm dưới ngưỡng pilot thống nhất.
- Lead time hoặc manual QA time cải thiện có ý nghĩa mà escaped defect không tăng.
- Ít nhất hai đội dùng lặp lại mỗi tuần và sẵn sàng trả phí/tiếp tục hợp đồng thử nghiệm.

### Giai đoạn 6 — Production GA và mở rộng

**Thực hiện**

- SSO, role mapping, audit export, billing/usage limit và data controls.
- Disaster recovery test, backup restore, load/capacity test và penetration test.
- Model rollout theo canary + evaluation gate.
- Production smoke test, draft patch hoặc integration mới chỉ được thêm dựa trên nhu cầu pilot.

**Exit criteria**

- SLO/error budget, incident response, RTO/RPO và support ownership được chốt.
- Security/privacy review hoàn tất; onboarding mới không cần can thiệp của đội phát triển.
- Unit economics và retention chứng minh use case đủ bền vững để mở rộng.

---

## 14. Những thứ giúp dự án thực sự nổi bật

### 14.1 Evidence graph thay vì chat transcript

Mỗi Recommendation hiển thị đường đi **criterion → Task → Tool Invocation → Evidence → Finding**. Người dùng có thể mở bằng chứng và biết chính xác phiên bản nào đã được test. Đây là khác biệt trực tiếp so với agent chỉ tạo narrative.

### 14.2 Replay và failure lab

Cho phép replay một Run với recorded tool outputs để debug planner/verifier mà không tác động hệ thống thật. Tạo failure lab chủ động kill worker, gây timeout, duplicate webhook, corrupt model output và kiểm tra hệ thống phục hồi. Production-readiness được chứng minh, không chỉ tuyên bố.

### 14.3 Shadow mode có comparison report

Agent chạy song song với QA, không tạo write action, rồi so sánh criteria, Finding và quyết định. Báo cáo cho thấy chỗ agent đúng/sai và thời gian có thể tiết kiệm. Đây là con đường bán hàng an toàn cho doanh nghiệp.

### 14.4 Policy simulator

Admin có thể nhập một hành động giả lập và xem Policy nào allow/deny/require approval trước khi áp dụng. Khi sửa Policy, hệ thống chạy lại trên lịch sử Run để phát hiện rule quá rộng hoặc quá chặt.

### 14.5 Change-aware test selection

Không chạy tất cả test một cách mù quáng. Hệ thống liên kết diff, dependency, historical failures và critical journeys để chọn test, nhưng luôn hiển thị phần coverage bị bỏ qua và lý do. Tối ưu tốc độ mà không che rủi ro.

### 14.6 Confidence dựa trên độ đầy đủ Evidence

Confidence không phải con số model tự nghĩ ra. Nó được tính từ criteria coverage, Evidence freshness, flaky history, environment health và verifier agreement. Thiếu dữ liệu dẫn tới `INCONCLUSIVE`, không phải câu trả lời tự tin giả.

### 14.7 Business outcome dashboard

Hiển thị time saved, lead time, disagreement, escaped defect và cost mỗi criterion/Run theo đội. Điều này giúp Engineering Manager đánh giá ROI và giúp đội sản phẩm ưu tiên đúng thay vì tối ưu số token/tool call.

---

## 15. Quyết định công nghệ từ ADR: giữ, sửa và loại bỏ

| Chủ đề | Quyết định hiện tại | Lý do |
| --- | --- | --- |
| Next.js | **Giữ** cho web/control plane | Phù hợp dashboard, onboarding và route ngắn hạn |
| TypeScript | **Giữ** làm ngôn ngữ chính | Chia sẻ contracts và tool schemas giữa web/worker |
| Vercel AI SDK | **Giới hạn ở UI/model helpers** | Không dùng làm durable workflow engine |
| LangGraph.js | **Tùy chọn, phạm vi hẹp** | Hữu ích cho graph suy luận; state nghiệp vụ vẫn do durable workflow sở hữu |
| Kimi/Moonshot | **Một adapter, không hard-code** | Model phải qua gateway, schema validation và eval gate |
| Inngest/Trigger.dev | **Ứng viên giai đoạn sớm** | Cần spike so với Temporal trên resume, approvals dài hạn và failure semantics |
| Temporal Cloud | **Khuyến nghị cho production target** | Workflow bền vững, timer/signal/retry và replay phù hợp Run dài hạn |
| PostgreSQL + Drizzle | **Giữ** | System of record type-safe, transaction và query/audit rõ ràng |
| E2B | **Ứng viên sandbox adapter** | Cần đánh giá isolation, network policy, startup time, region và cost |
| Playwright | **Browser adapter mặc định** | Deterministic, trace tốt và đội có thể kiểm soát test artifacts |
| TinyFish | **Adapter thử nghiệm** | Chỉ giữ nếu eval cho thấy tốt hơn ở journey mơ hồ hoặc maintenance cost |
| Langfuse | **Giữ như ứng viên model observability** | Dùng cùng OpenTelemetry, không thay system/audit telemetry |
| SSE | **Giữ cho live updates** | Đơn giản; stream persisted run events, không stream trực tiếp process memory |

Các lựa chọn vendor chưa được coi là quyết định cuối cho đến khi có spike, cost model, security review và ADR tương ứng.

---

## 16. Build vs. buy

### Nên tự xây vì là lợi thế sản phẩm

- Domain model cho Change, criteria, Evidence, Finding và Recommendation.
- Risk-based planning và evidence sufficiency.
- Policy semantics cho agent actions.
- Run experience, approval UX và business metrics.
- Evaluation datasets/cases phản ánh workflow khách hàng.

### Nên mua hoặc dùng managed service trước

- Workflow hosting, model hosting, object storage, secret manager và auth.
- Sandbox/browser infrastructure nếu đáp ứng isolation và cost.
- Base observability, error tracking, email/notification delivery.

Không tự xây hạ tầng phổ thông trước khi chứng minh workflow tạo giá trị.

---

## 17. Các ADR cần viết tiếp

Chỉ tạo ADR sau khi đã thử nghiệm trade-off thực tế:

1. Durable workflow engine: Temporal vs Inngest/Trigger.dev.
2. Source of truth và event/audit persistence model.
3. Sandbox trust model và vendor selection.
4. Policy evaluation model và approval binding.
5. Multi-tenant isolation strategy.
6. Model Gateway, routing và data residency.
7. Evidence retention, checksum và deletion policy.

ADR 001/002 hiện là tài liệu khám phá ban đầu; không nên coi các đoạn code minh họa hoặc vendor nêu trong đó là production contract.

---

## 18. Definition of Done cho một tính năng agent

Một capability chỉ được coi là hoàn thành khi:

- Có user outcome và metric thành công rõ ràng.
- Domain term và state transition không mơ hồ.
- Tool input/output có schema, timeout, permission và risk tier.
- Có idempotency/reconcile strategy cho side effect.
- Có positive, failure, adversarial và tenant-isolation tests.
- Có Evidence/audit events đủ để giải thích kết quả.
- Có offline eval case và regression threshold.
- Có telemetry, alert và runbook cho failure chính.
- Có cost/budget limit và data-retention behavior.
- UI diễn đạt được trạng thái `INCONCLUSIVE`, stale và approval expiry.

---

## 19. Rủi ro lớn nhất và cách giảm thiểu

| Rủi ro | Tác động | Giảm thiểu |
| --- | --- | --- |
| Scope quá rộng | Không đạt chất lượng ở use case nào | Giữ PR-to-Release Assurance là mũi nhọn đến hết pilot |
| Model hallucination | Recommendation sai | Structured outputs, Evidence linkage, independent verifier, `INCONCLUSIVE` |
| Prompt injection/tool abuse | Rò rỉ dữ liệu hoặc side effect | Untrusted-data handling, policy engine, sandbox, allowlist, approval |
| Test flaky/môi trường kém | Mất niềm tin | Environment health checks, retry classification, confidence penalty |
| Cost/latency cao | Không có unit economics | Budget per Run, test selection, model routing, cache an toàn |
| Vendor lock-in | Khó đổi model/workflow/sandbox | Adapter tại seam có biến thể thật, domain state độc lập vendor |
| Approval fatigue | Người dùng approve mù | Risk tiers, exact diff/effect, policy tuning, metrics về reject/wait |
| Không chứng minh ROI | Pilot không chuyển đổi | Baseline từ Giai đoạn 0 và business dashboard từ đầu |

---

## 20. Mốc thành công của sản phẩm

Sản phẩm được xem là đi đúng hướng khi một đội khách hàng có thể:

1. Kết nối repository và staging an toàn trong dưới một giờ.
2. Chạy shadow mode trên Change thật mà không ảnh hưởng workflow hiện tại.
3. Nhận Recommendation có Evidence mà QA tin và kiểm tra lại được.
4. Tiết kiệm thời gian kiểm chứng lặp lại mà không tăng escaped defect.
5. Biết chính xác agent đã đọc gì, làm gì, tốn bao nhiêu và ai đã phê duyệt.
6. Phục hồi Run sau lỗi hạ tầng mà không tạo side effect trùng.
7. Mở rộng quyền từng bước dựa trên Policy và dữ liệu pilot, không dựa trên niềm tin mù vào model.

Đó là ranh giới giữa một demo agent và một sản phẩm doanh nghiệp có thể vận hành thật.
