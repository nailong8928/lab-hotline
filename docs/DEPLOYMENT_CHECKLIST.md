# Lab Hotline 部署清单（全程不绑卡、$0 自费方案）

> **核心原则**：全程不绑个人银行卡、不花自己的钱。如果任何一步弹出必须绑定信用卡/扣费的提示，请立即暂停并与你确认后再继续。

---

## 一、需要注册/准备的账号清单

| 序号 | 平台 | 用途 | 费用 / 额度 | 是否需要绑卡 |
| --- | --- | --- | --- | --- |
| 1 | **Devpost** (`https://twilio.devpost.com/`) | 报名黑客松 + 申请 $25 Twilio 优惠码 + 最终提交 | 免费 | 否 |
| 2 | **GitHub** (`https://github.com/`) | 托管公开开源仓库（带 MIT 许可证） | 免费 | 否 |
| 3 | **Twilio** (`https://www.twilio.com/try-twilio`) | 语音通话（ConversationRelay）、买号码、发短信 | 试用免费 + 黑客松 **$25 优惠码** | 用优惠码升级，**不绑卡** |
| 4 | **Render** (`https://render.com/`) | 部署 Node.js 后端 + HTTPS + WebSocket (`wss://`) | Free Plan（750 小时/月） | 否（用 GitHub 登录） |
| 5 | **LLM 接口**（任选其一，OpenAI 兼容格式） | 语音对话理解与工具调用 | 见下方免费方案 | 否 |

### 推荐的免费 LLM 接口（均支持 OpenAI 兼容格式，无需绑卡）
- **方案 A：Groq（推荐，延迟极低，非常适合语音通话）**
  - 注册：`https://console.groq.com/`
  - `LLM_BASE_URL=https://api.groq.com/openai/v1`
  - `LLM_MODEL=llama-3.3-70b-versatile`
- **方案 B：Google AI Studio (Gemini OpenAI 兼容端点)**
  - 注册：`https://aistudio.google.com/`
  - `LLM_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai`
  - `LLM_MODEL=gemini-2.5-flash`
- **方案 C：零成本本地兜底模式**
  - 留空 `LLM_API_KEY`，系统自动使用内置确定性 STM32 计算引擎，依然支持中英文 4 个计算器与模拟通话。

---

## 二、分步操作指南（每一步点哪里）

### 第 1 步：报名黑客松并申请 Twilio $25 优惠码（最优先！）
> ⚠️ **关键时间节点（官方规则已核实）**：
> - 优惠码申请截止：**北京时间 2027-01-23 04:00**（Jan 22, 2027 12:00 PM PT）
> - 节假日暂停发放：**2026-12-23 至 2027-01-04 暂停审核发放**（先到先得，越早提交越好！）
> - 优惠码有效期至：**北京时间 2027-01-26 09:00**（提交截止时间）

1. 打开 `https://twilio.devpost.com/` -> 点击 **Join Hackathon** 完成报名。
2. 点击页面顶部的 **Resources** 标签页 -> 找到 **Twilio $25 Promo Code / Credit Request Form** 链接并提交申请。
3. 同时去 `https://www.twilio.com/try-twilio` 注册一个免费 Twilio 账号（不需要绑卡，验证邮箱和手机号即可）。
4. 收到 $25 优惠码邮件后，登录 Twilio Console：
   - 点击右上角 **Upgrade**（升级试用账号）-> 选择 **Promo Code** 输入优惠码，直接用 $25 额度升级为正式账号（**注意：不要填写信用卡；如果系统强制要求绑卡，立刻停下来确认**）。
   - 如果已经是正式账号，点左侧 **Billing -> Add Funds -> Promo Code** 兑换。

### 第 2 步：把代码推到公开 GitHub 仓库
1. 登录 GitHub -> 右上角 `+` -> **New repository**。
2. 仓库名填 `lab-hotline`，可见性选 **Public**（官方规则强制要求公开仓库）。
3. 将本项目代码包解压后的全部文件推上去（确认根目录包含 `LICENSE`、`README.md`、`package.json`，**绝对不要上传 `.env` 文件**）。
4. 推送完成后，刷新 GitHub 仓库主页，确认右侧 **About** 栏明确显示 **MIT license**（官方要求许可证在仓库顶部可见）。

### 第 3 步：在 Render 免费层部署后端
1. 打开 `https://render.com/` -> 用 GitHub 账号登录。
2. 点击右上角 **New +** -> 选择 **Web Service**（或 **Blueprint** 直接识别仓库里的 `render.yaml`）。
3. 选择你的 `lab-hotline` 仓库，按如下配置：
   - **Runtime**: `Node`
   - **Build Command**: 留空（本项目零外部依赖，秒级启动）
   - **Start Command**: `node src/server.js`
   - **Instance Type**: **Free ($0/month)**
4. 在 **Environment Variables** 中添加以下环境变量：
   - `PUBLIC_BASE_URL` = 你的 Render 域名，例如 `https://lab-hotline.onrender.com`（末尾不要加 `/`）
   - `LLM_BASE_URL` = 例如 `https://api.groq.com/openai/v1`
   - `LLM_API_KEY` = 你的 LLM API Key
   - `LLM_MODEL` = 例如 `llama-3.3-70b-versatile`
   - `TWILIO_ACCOUNT_SID` = 从 Twilio Console 首页复制
   - `TWILIO_AUTH_TOKEN` = 从 Twilio Console 首页复制
   - `TWILIO_PHONE_NUMBER` = 第 4 步买到的号码（如 `+1xxxxxxxxxx`）
   - `TWILIO_VALIDATE_SIGNATURE` = `true`（首次调试若遇到签名问题可临时设 `false`，调通后改回 `true`）
   - `ENABLE_SMS_DELIVERY` = `true`
5. 点击 **Create Web Service**，等待 1 分钟部署完成。
6. 浏览器访问 `https://<你的域名>/health`，看到 `{"status":"ok",...}` 即部署成功！

> 💡 **Render Free 层休眠提示**：Render 免费实例在 15 分钟无请求后会休眠，首次唤醒需约 20-40 秒。**录制演示视频前和评委评审期间**，可以先访问一次网页或用免费监控（如 UptimeRobot 每 14 分钟 ping 一次 `/health`）保持热启动，避免电话首响超时。

### 第 4 步：用 $25 优惠码买一个 Twilio 号码并配置 Webhook
1. 确认 Twilio 账号已经用 $25 优惠码升级（试用账号无法使用 ConversationRelay）。
2. 在 Twilio Console 左侧点击 **Phone Numbers -> Manage -> Buy a number**。
3. 国家选 **United States**，勾选 **Capabilities: Voice + SMS**，点击 **Search**。
4. 选一个本地号码（约 **$1.15/月**，直接从 $25 优惠码扣除），点击 **Buy**。
5. 买完后点击该号码进入详情页，找到 **Voice Configuration**：
   - **Configure with**: `Webhook, TwiML Bin, Function, Studio Flow, Proxy Service`
   - **A call comes in**: `Webhook`
   - **URL**: `https://<你的Render域名>/voice`
   - **HTTP Method**: `HTTP POST`
6. 点击底部的 **Save configuration**。
7. 回到 Render 控制台，把 `TWILIO_PHONE_NUMBER` 填入刚买的号码（E.164 格式，例如 `+14155551234`），保存并触发重新部署。

---

## 三、费用预估（全程 $0 自费）

| 项目 | 单价参考 | 预计黑客松期间消耗 | 资金来源 | 自费金额 |
| --- | --- | --- | --- | --- |
| Twilio 美国号码（Voice + SMS） | ~$1.15 / 月 | ~$2.30（2 个月） | $25 优惠码 | $0 |
| Twilio 呼入语音 + ConversationRelay | ~$0.02 - $0.05 / 分钟 | 约 60 分钟 ≈ $3.00 | $25 优惠码 | $0 |
| Twilio 短信下发（SMS） | ~$0.0079 / 条 | 约 50 条 ≈ $0.40 | $25 优惠码 | $0 |
| Render Web Service | Free Plan | $0 | 免费额度 | $0 |
| LLM API（Groq / Gemini / 本地兜底） | 免费层 | $0 | 免费额度 | $0 |
| **合计** | — | **约 $5.70（远低于 $25 额度）** | **全部走免费额度/优惠码** | **$0** |

> ⚠️ **注意**：美国号码发短信到美国/加拿大号码通常还涉及 A2P 10DLC 登记限制（未登记时短信可能被运营商拦截）。如果发短信提示 30034 等错误，**千万不要付费注册 A2P 品牌**——我们的网页端 `/s/:id` 短链和网页演示页已经完整支持免短信查看和复制代码，通话中仍可正常运行。
