/**
 * SendGrid Mail Send API 封装
 * POST https://api.sendgrid.com/v3/mail/send
 */

const SENDGRID_URL = 'https://api.sendgrid.com/v3/mail/send';
/** 单请求 personalizations 上限为 1000，默认每批 500 更稳妥 */
const DEFAULT_BATCH_SIZE = 500;
/** 批次间隔（ms），减轻限流 */
const BATCH_DELAY_MS = 200;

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

    try {
      const result = await postMailSend(apiKey, payload);
      const entry = {
        index: batchIndex,
        count: chunk.length,
        status: result.status,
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
    batches,
    failed,
  };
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
 * @param {object} payload
 */
async function postMailSend(apiKey, payload) {
  const res = await fetch(SENDGRID_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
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
  DEFAULT_BATCH_SIZE,
  SENDGRID_URL,
};
