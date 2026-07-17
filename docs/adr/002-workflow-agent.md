Đồng ý. Việc setup môi trường cho **Next.js + Vercel AI SDK + LangGraph.js + Kimi (Moonshot AI)** cần sự rõ ràng về mặt luồng đi (flow) và cách chúng giao tiếp với nhau.

Đây là luồng kỹ thuật chi tiết từ lúc khởi tạo đến khi gọi công cụ (tool) và trả kết quả.

## 1. Mối quan hệ giữa các thành phần

Trước khi code, hãy nhìn vào kiến trúc tổng thể:

* **Next.js (App Router):** Đóng vai trò là "Cửa hàng". Nó cung cấp giao diện (UI) và nhận Request từ người dùng thông qua API Route (`/api/chat`).
* **Vercel AI SDK:** Là "Nhân viên lễ tân". Nó nhận lệnh từ Next.js, gọi sang LangGraph, và **stream** kết quả từng phần (text, state) trả về cho UI mượt mà.
* **LangGraph.js:** Là "Trưởng phòng vận hành" (Orchestrator). Nơi đây định nghĩa **State Graph** (Sơ đồ trạng thái: Bước 1 làm gì, bước 2 gọi ai, lỗi thì quay lại đâu).
* **Kimi (Moonshot AI):** Là "Bộ não". LangGraph sẽ gửi thông tin cho Kimi để suy luận và Kimi sẽ ra quyết định "cần gọi công cụ nào" (Function Calling).

---

## 2. Setup luồng hệ thống (Interactive Flow)

Dưới đây là một widget mô phỏng luồng gọi của hệ thống, giúp bạn dễ hình dung cách dữ liệu chạy:

---

## 3. Các bước triển khai cấu hình chi tiết

### Bước 1: Khởi tạo và cài đặt Dependencies

Tạo project Next.js và cài đặt các package cốt lõi:

```bash
npx create-next-app@latest my-qa-agent
cd my-qa-agent

# Cài Vercel AI SDK và provider tương thích với OpenAI (để dùng Kimi)
npm install ai @ai-sdk/openai

# Cài LangGraph và LangChain cho JS/TS
npm install @langchain/core @langchain/openai @langchain/langgraph

```

### Bước 2: Cấu hình Kimi (Moonshot AI) Provider

Kimi sử dụng API tương thích hoàn toàn với chuẩn của OpenAI. Vì vậy, ta sẽ dùng gói `@langchain/openai` hoặc `@ai-sdk/openai` và "trỏ" URL về server của Kimi.

Tạo file `.env.local` ở thư mục gốc:

```env
# Lấy API Key từ platform của Moonshot (Kimi)
MOONSHOT_API_KEY="sk-xxxxxxxxxxxxxxxxxxxxxxxx"
MOONSHOT_BASE_URL="https://api.moonshot.cn/v1"

```

Tạo một file config để khởi tạo model Kimi: `src/lib/llm.ts`

```typescript
import { ChatOpenAI } from "@langchain/openai";

// Khởi tạo LLM Kimi thông qua Langchain để truyền vào LangGraph
export const kimiModel = new ChatOpenAI({
  modelName: "moonshot-v1-32k", // Hoặc 8k, 128k tùy nhu cầu
  openAIApiKey: process.env.MOONSHOT_API_KEY,
  configuration: {
    baseURL: process.env.MOONSHOT_BASE_URL,
  },
  temperature: 0.1, // Nên để thấp cho các tác vụ Agent cần sự chính xác
});

```

### Bước 3: Định nghĩa State và Tools cho LangGraph

Tạo thư mục `src/agent/` và bắt đầu định nghĩa "Trưởng phòng vận hành" LangGraph.

Tạo file `src/agent/state.ts`:

```typescript
import { BaseMessage } from "@langchain/core/messages";

// Định nghĩa dữ liệu mà Agent sẽ mang theo trong suốt quá trình chạy
export interface AgentState {
  messages: BaseMessage[];
  goal: string;
  currentStep: string;
  // ... có thể thêm các trường khác như kết quả tool, lỗi...
}

```

Tạo file `src/agent/tools.ts`: (Giả sử ta dùng TinyFish để test web)

```typescript
import { DynamicStructuredTool } from "@langchain/core/tools";
import { z } from "zod";

// Khai báo Tool để Kimi biết cách gọi
export const webTestTool = new DynamicStructuredTool({
  name: "run_web_test",
  description: "Dùng để thao tác trình duyệt và test giao diện (via TinyFish).",
  schema: z.object({
    url: z.string().describe("Đường dẫn trang web cần test"),
    action: z.string().describe("Hành động cần làm, ví dụ: 'Click nút Đăng nhập'"),
  }),
  func: async ({ url, action }) => {
    // Nơi đây gọi API thật tới TinyFish
    console.log(`Đang chạy TinyFish trên ${url} với hành động: ${action}`);
    return JSON.stringify({ status: "success", result: "Đã click thành công" });
  },
});

export const tools = [webTestTool];

```

### Bước 4: Xây dựng LangGraph (Bộ xương Agent)

Tạo file `src/agent/graph.ts`:

```typescript
import { StateGraph, START, END } from "@langchain/langgraph";
import { kimiModel } from "../lib/llm";
import { tools } from "./tools";
import { AgentState } from "./state";
import { ToolNode } from "@langchain/langgraph/prebuilt";

// 1. Tạo node xử lý LLM (Kimi suy nghĩ)
const callModel = async (state: AgentState) => {
  // Bind tools vào Kimi để nó biết nó có "đồ chơi" gì
  const modelWithTools = kimiModel.bindTools(tools);
  const response = await modelWithTools.invoke(state.messages);
  return { messages: [response] };
};

// 2. Node thực thi Tool (Nếu Kimi quyết định gọi tool)
const toolNode = new ToolNode(tools);

// 3. Hàm logic rẽ nhánh (Kiểm tra xem Kimi có muốn gọi tool không)
const shouldContinue = (state: AgentState) => {
  const lastMessage = state.messages[state.messages.length - 1];
  // Nếu thông báo cuối cùng là Kimi muốn gọi hàm -> chuyển sang ToolNode
  if ("tool_calls" in lastMessage && Array.isArray(lastMessage.tool_calls) && lastMessage.tool_calls.length > 0) {
    return "tools";
  }
  return END;
};

// 4. Lắp ráp Graph
const workflow = new StateGraph<AgentState>({
  channels: {
    messages: {
      value: (x, y) => x.concat(y), // Nối tin nhắn mới vào danh sách cũ
      default: () => [],
    },
    goal: { value: null, default: () => "" },
    currentStep: { value: null, default: () => "start" },
  },
})
  .addNode("agent", callModel)
  .addNode("tools", toolNode)
  .addEdge(START, "agent")
  .addConditionalEdges("agent", shouldContinue) // Quyết định rẽ nhánh
  .addEdge("tools", "agent"); // Chạy tool xong thì quay lại hỏi Kimi

// Biên dịch đồ thị
export const agentGraph = workflow.compile();

```

### Bước 5: Cầu nối Vercel AI SDK ở Route API

Đây là nơi kết nối LangGraph với Next.js UI thông qua Vercel AI SDK.

Tạo file `src/app/api/chat/route.ts`:

```typescript
import { agentGraph } from "@/agent/graph";
import { HumanMessage } from "@langchain/core/messages";
import { streamText } from 'ai';

export async function POST(req: Request) {
  const { messages } = await req.json();
  const latestMessage = messages[messages.length - 1].content;

  // Sử dụng tính năng stream streamText của Vercel AI SDK (đòi hỏi xử lý adapter cho LangGraph)
  // Vì LangGraph trả về Event Stream riêng, bạn cần chuyển đổi nó
  
  // (Mã giả minh họa luồng - việc chuyển đổi stream LangGraph -> Vercel AI SDK cần cấu hình phức tạp hơn tùy version)
  const stream = await agentGraph.streamEvents(
      { messages: [new HumanMessage(latestMessage)], goal: latestMessage },
      { version: "v2" }
  );

  // Parse stream từ LangGraph và trả về Frontend thông qua Vercel AI SDK
  // ...
  
  return new Response("Streaming response...", { status: 200 });
}

```

*(Lưu ý ở Bước 5: Việc kết nối Stream giữa LangGraph và `useChat` của Vercel AI SDK đôi khi cần viết một custom stream adapter. Vercel có tài liệu cập nhật liên tục về việc tích hợp LangChain/LangGraph).*

---

## 4. Tóm lược quan trọng

* **Đổi `baseURL`:** Điểm mấu chốt để Kimi chạy được trong hệ sinh thái này là sử dụng `ChatOpenAI` của Langchain nhưng trỏ `baseURL` về `[https://api.moonshot.cn/v1](https://api.moonshot.cn/v1)`.
* **Không code Agent Logic vào Route API:** Toàn bộ tư duy vòng lặp (vòng while, if/else, retry) **phải nằm ở LangGraph (`graph.ts`)**, API Route của Next.js chỉ có nhiệm vụ nhận HTTP Request, ném vào LangGraph và stream kết quả ra ngoài.