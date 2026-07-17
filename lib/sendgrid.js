/**
 * SendGrid Mail Send API 封装
 * POST https://api.sendgrid.com/v3/mail/send
 */

const SENDGRID_URL = 'https://api.sendgrid.com/v3/mail/send';
/** 单请求 personalizations 上限为 1000，默认每批 500 更稳妥 */
const DEFAULT_BATCH_SIZE = 500;
/** 批次间隔（ms），减轻限流 */
const BATCH_DELAY_MS = 200;
/** SendGrid 邮件请求体上限约 30MB */
const MAX_MAIL_SIZE_BYTES = 30 * 1024 * 1024;

/**
 * @param {object} options
 * @param {string} options.apiKey
 * @param {string} options.fromEmail
 * @param {string} [options.fromName]
 * @param {string} [options.replyTo]
 * @param {string} options.subject
 * @param {string} options.htmlContent
 * @param {Array<{email: string, name?: string}>} options.recipients
 * @param {Array<object>} [options.attachments]
 * @param {number} [options.batchSize]
 * @returns {Promise<object>}
 */
async function sendBatch(options) {
  const {
    apiKey,
    fromEmail,
    fromName,
    replyTo,
    subject,
    htmlContent,
    recipients,
    attachments = [],
    batchSize = DEFAULT_BATCH_SIZE,
  } = options;

  if (!apiKey || !fromEmail || !subject || htmlContent == null || htmlContent === '') {
    throw new Error('缺少必填参数：apiKey / fromEmail / subject / htmlContent');
  }
  if (!Array.isArray(recipients) || recipients.length === 0) {
    throw new Error('收件人列表为空');
  }

  const size = Math.min(Math.max(1, batchSize || DEFAULT_BATCH_SIZE), 1000);
  const batches = [];
  const failed = [];
  let maxSizeBytes = 0;

  for (let i = 0; i < recipients.length; i += size) {
    const chunk = recipients.slice(i, i + size);
    const batchIndex = Math.floor(i / size);
    const payload = buildPayload({
      fromEmail,
      fromName,
      replyTo,
      subject,
      htmlContent,
      recipients: chunk,
      attachments,
    });

    const bodyStr = JSON.stringify(payload);
    const sizeBytes = Buffer.byteLength(bodyStr, 'utf8');
    if (sizeBytes > maxSizeBytes) maxSizeBytes = sizeBytes;

    if (sizeBytes > MAX_MAIL_SIZE_BYTES) {
      const entry = {
        index: batchIndex,
        count: chunk.length,
        status: 413,
        sizeBytes,
        error: `邮件请求体 ${formatSize(sizeBytes)} 超过 SendGrid 限制 ${formatSize(MAX_MAIL_SIZE_BYTES)}（${sizeBytes} / ${MAX_MAIL_SIZE_BYTES} bytes）`,
      };
      batches.push(entry);
      failed.push(entry);
      continue;
    }

    try {
      const result = await postMailSend(apiKey, bodyStr);
      const entry = {
        index: batchIndex,
        count: chunk.length,
        status: result.status,
        sizeBytes,
      };
      if (result.ok) {
        batches.push(entry);
      } else {
        entry.error = result.error;
        batches.push(entry);
        failed.push(entry);
      }
    } catch (err) {
      const entry = {
        index: batchIndex,
        count: chunk.length,
        status: 0,
        sizeBytes,
        error: err.message || String(err),
      };
      batches.push(entry);
      failed.push(entry);
    }

    if (i + size < recipients.length && BATCH_DELAY_MS > 0) {
      await sleep(BATCH_DELAY_MS);
    }
  }

  return {
    ok: failed.length === 0,
    totalRecipients: recipients.length,
    batchSize: size,
    messageSize: buildMessageSize(maxSizeBytes),
    batches,
    failed,
  };
}

/**
 * @param {number} bytes
 */
function buildMessageSize(bytes) {
  const n = Number(bytes) || 0;
  return {
    bytes: n,
    kb: Math.round((n / 1024) * 100) / 100,
    // 4 位小数，避免小邮件显示为 0 MB
    mb: Math.round((n / (1024 * 1024)) * 10000) / 10000,
    limitBytes: MAX_MAIL_SIZE_BYTES,
    limitMb: 30,
    withinLimit: n <= MAX_MAIL_SIZE_BYTES,
  };
}

/**
 * @param {number} bytes
 */
function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(2)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * @param {object} p
 */
function buildPayload(p) {
  const personalizations = p.recipients.map((r) => {
    const to = { email: r.email };
    if (r.name) to.name = r.name;
    return { to: [to] };
  });

  const body = {
    personalizations,
    from: {
      email: p.fromEmail,
    },
    subject: p.subject,
    content: [
      {
        type: 'text/html',
        value: p.htmlContent,
      },
    ],
  };

  if (p.fromName && String(p.fromName).trim()) {
    body.from.name = String(p.fromName).trim();
  }

  if (p.replyTo && String(p.replyTo).trim()) {
    body.reply_to = { email: String(p.replyTo).trim() };
  }

  if (p.attachments && p.attachments.length > 0) {
    body.attachments = p.attachments;
  }

  return body;
}

/**
 * @param {string} apiKey
 * @param {object|string} payload 对象或已序列化的 JSON 字符串
 */
async function postMailSend(apiKey, payload) {
  const body = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const res = await fetch(SENDGRID_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body,
  });

  // 202 Accepted = 成功
  if (res.status === 202) {
    return { ok: true, status: 202 };
  }

  let error = `HTTP ${res.status}`;
  const raw = await res.text().catch(() => '');
  if (raw) {
    try {
      const data = JSON.parse(raw);
      if (data && Array.isArray(data.errors) && data.errors.length) {
        error = data.errors
          .map((e) => {
            const field = e.field ? `[${e.field}] ` : '';
            return field + (e.message || JSON.stringify(e));
          })
          .join('; ');
      } else if (data && data.message) {
        error = data.message;
      } else {
        error = raw.slice(0, 500);
      }
    } catch {
      error = raw.slice(0, 500);
    }
  }

  return { ok: false, status: res.status, error };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

module.exports = {
  sendBatch,
  buildPayload,
  postMailSend,
  buildMessageSize,
  formatSize,
  DEFAULT_BATCH_SIZE,
  MAX_MAIL_SIZE_BYTES,
  SENDGRID_URL,
};
