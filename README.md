# SendGrid 批量发信器

基于 Node.js 的本地 Web 工具，通过 [SendGrid Mail Send API](https://www.twilio.com/docs/sendgrid/api-reference/mail-send/mail-send) 批量发送 HTML 邮件，支持附件与收件人文件导入。

## 功能

- 单账号：发件邮箱 + SendGrid API Key
- 回信邮箱、发件人昵称、主题、HTML 正文
- 收件人：多行文本 + TXT/CSV 上传（自动去重）
- 附件：添加 / 删除列表
- 按批调用 API（默认每批 500，上限 1000 personalization）
- API Key 仅内存使用，不写日志、不落盘

## 环境要求

- Node.js **18+**（使用内置 `fetch`）

## 快速开始

```bash
npm install
npm start
```

浏览器打开：<http://127.0.0.1:3000>

可选环境变量：

| 变量 | 默认 | 说明 |
|------|------|------|
| `PORT` | `3000` | 端口 |
| `HOST` | `127.0.0.1` | 监听地址 |

## SendGrid 前置条件

1. 在 [SendGrid](https://app.sendgrid.com/) 完成发件人身份 / 域名验证
2. 创建 API Key，权限需包含 **Mail Send**
3. 发件邮箱必须是已验证地址

## 界面字段

| 字段 | 必填 | 说明 |
|------|------|------|
| 发件邮箱 | 是 | `from.email` |
| API Key | 是 | `Authorization: Bearer …` |
| 回信邮箱 | 否 | `reply_to` |
| 发件人昵称 | 否 | `from.name` |
| 主题 | 是 | `subject` |
| 内容 | 是 | HTML，`content[type=text/html]` |
| 收件人文本 | 二选一/可并用 | 每行一个；支持 `Name <email>` |
| 收件人文件 | 二选一/可并用 | `.txt` / `.csv` |
| 附件 | 否 | Base64 后写入 `attachments` |

## 收件人格式示例

```
alice@example.com
Bob <bob@example.com>
```

CSV 中只要某列/行含合法邮箱即可被识别。

## API

`POST /api/send`（`multipart/form-data`）

成功时 SendGrid 返回 **202 Accepted**；本服务汇总各批次结果返回 JSON。

## 安全提示

- 默认只绑定本机回环地址，请勿直接暴露到公网
- 勿在公共电脑上保存 API Key
- 请遵守反垃圾邮件法规与收件人同意要求

## 目录结构

```
├── server.js
├── lib/
│   ├── sendgrid.js
│   ├── recipients.js
│   └── attachments.js
└── public/
    ├── index.html
    ├── styles.css
    └── app.js
```
