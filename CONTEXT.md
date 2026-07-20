# Release Assurance Autopilot

Ngôn ngữ chung cho hệ thống kiểm chứng một thay đổi phần mềm trước khi phát hành, thu thập bằng chứng và điều phối các quyết định cần con người chịu trách nhiệm.

## Tổ chức và quyền truy cập

**Workspace**:
Không gian cô lập dữ liệu, thành viên, chính sách và kết nối của một tổ chức khách hàng.
_Avoid_: Tenant, account, project

**Connection**:
Quyền truy cập do một Workspace cấp cho một hệ thống bên ngoài, với phạm vi quyền và chủ sở hữu xác định.
_Avoid_: Integration, credential

## Công việc kiểm chứng

**Change**:
Một phiên bản phần mềm đang được đề nghị kiểm chứng hoặc phát hành, được nhận diện bất biến bằng commit hoặc build artifact.
_Avoid_: PR, patch, release

**Objective**:
Kết quả người dùng muốn xác nhận cho một Change, có thể bắt đầu bằng ngôn ngữ tự nhiên và phải được chuẩn hóa trước khi thực thi.
_Avoid_: Prompt, request, command

**Assurance Run**:
Một lần xử lý bền vững của hệ thống cho một Change và Objective cụ thể, lưu toàn bộ kế hoạch, hành động, bằng chứng và quyết định.
_Avoid_: Agent session, chat, job

**Plan**:
Phiên bản kế hoạch có cấu trúc mà hệ thống đề xuất để hoàn thành một Assurance Run.
_Avoid_: Chain of thought, checklist

**Task**:
Đơn vị công việc có thể thực thi và kiểm chứng độc lập trong một Plan.
_Avoid_: Step, action, job

**Tool**:
Khả năng đã được khai báo mà hệ thống có thể sử dụng để đọc dữ liệu hoặc tạo thay đổi trong một hệ thống đích.
_Avoid_: Function, plugin, integration

**Tool Invocation**:
Một lần yêu cầu thực thi Tool với đầu vào, danh tính thực thi, kết quả và khóa chống trùng lặp được ghi lại.
_Avoid_: Tool call, action

## Kiểm soát và kết quả

**Policy**:
Quy tắc xác định Tool nào được phép dùng, trong điều kiện nào và ai phải phê duyệt.
_Avoid_: Guardrail, prompt rule

**Approval Request**:
Ảnh chụp bất biến của một hành động dự kiến đang chờ một người có thẩm quyền chấp thuận hoặc từ chối.
_Avoid_: Confirmation, permission popup

**Evidence**:
Kết quả bất biến có nguồn gốc và thời điểm rõ ràng, dùng để chứng minh hoặc bác bỏ một nhận định về Change.
_Avoid_: Log, output, context

**Finding**:
Một vấn đề hoặc quan sát có mức độ ảnh hưởng, phạm vi và Evidence đi kèm.
_Avoid_: Error, note, result

**Remediation Proposal**:
Một bản sửa do hệ thống đề xuất cho Finding, được tạo và kiểm thử trong môi trường cô lập. Việc xuất bản nó lên branch và Draft Pull Request riêng cần Approval Request hợp lệ; nó không thay đổi Change gốc và không được tự động merge hoặc deploy.
_Avoid_: Auto-fix, patch, repair

**Release Recommendation**:
Kết luận của một Assurance Run về việc có nên phát hành Change, kèm độ tin cậy, Finding và điều kiện còn thiếu; đây không phải quyết định phát hành của con người.
_Avoid_: Agent answer, approval, verdict
