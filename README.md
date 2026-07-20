# Autopilot Agent

Release Assurance Autopilot giúp đội phần mềm kiểm chứng một thay đổi từ yêu cầu đến bằng chứng và khuyến nghị phát hành, với sự giám sát chặt chẽ của con người (human-in-the-loop) tại các hành động rủi ro.

![System Overview](./public/sys.png)

## Tại sao dự án này ra đời?

Đội ngũ phát triển phần mềm thường mất rất nhiều thời gian để kiểm tra thủ công các thay đổi (Pull Request, Issue) trước khi phát hành lên môi trường thực tế (Production). Các rủi ro tiềm ẩn, thiếu sót bằng chứng kiểm thử (logs, tests) hoặc bỏ sót các quy định an toàn có thể dẫn đến hậu quả nghiêm trọng. 

Autopilot Agent giải quyết vấn đề này bằng cách tự động hóa luồng công việc (workflow): thu thập bằng chứng kiểm thử, đánh giá rủi ro, và đưa ra khuyến nghị phát hành. Hệ thống giúp các kỹ sư (Software Engineers), người quản lý phát hành (Release Managers), và kỹ sư QA đưa ra quyết định nhanh chóng, chính xác và an toàn hơn. Đặc biệt, hệ thống **không bao giờ tự động thực thi** các hành động rủi ro mà luôn dừng lại để yêu cầu sự phê duyệt từ con người (Human-in-the-loop).

## Tổng quan Hệ thống (System Architecture)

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

Hệ thống được thiết kế linh hoạt với kiến trúc bao gồm:
- **Frontend/Backend**: Ứng dụng Next.js đóng vai trò quản lý giao diện và điều phối luồng công việc.
- **Agent Reasoning**: Sử dụng mô hình AI (Qwen Model Studio) để phân tích bằng chứng và đưa ra quyết định.
- **Cloud Infrastructure (Alibaba Cloud)**: Backend có thể được triển khai trên Function Compute (FC3), sử dụng Object Storage Service (OSS) để lưu trữ bằng chứng, và Simple Log Service (SLS) để theo dõi hệ thống.
- **Test Workspace**: Tích hợp Playwright để chạy các kiểm tra hồi quy tự động.

## Hướng dẫn sử dụng (Cách dùng)

Bạn có thể chạy hệ thống cục bộ (Local Setup) thông qua chế độ "safe fallback demo". Chế độ này sử dụng các cấu hình mẫu không yêu cầu kết nối thực tế tới các dịch vụ đám mây, giúp bạn dễ dàng trải nghiệm quy trình.

**Cài đặt:**
```bash
# Cài đặt các thư viện cần thiết
pnpm install

# Sao chép file môi trường (sử dụng các giá trị mặc định trống cho cloud)
cp .env.example .env.local

# Chạy các kiểm tra cơ bản
pnpm secret:scan
pnpm lint

# Khởi chạy ứng dụng
pnpm dev
```

Sau khi ứng dụng khởi chạy, bạn có thể truy cập trên trình duyệt để quản lý các Assurance Run, xem các bằng chứng được tự động thu thập và thực hiện phê duyệt (Approve/Reject) các khuyến nghị.

## Tác giả

Dự án này được phát triển bởi **devonxjz**.

---
*Lưu ý: Đây là phiên bản MVP (Minimum Viable Product). Hệ thống được thiết kế với cơ chế giới hạn an toàn và yêu cầu con người phê duyệt cho bất kỳ hành động nào thay đổi trạng thái của môi trường.*
