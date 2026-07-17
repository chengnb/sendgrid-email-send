/**
 * 将 multer 内存文件转为 SendGrid attachments 格式
 * https://www.twilio.com/docs/sendgrid/api-reference/mail-send/mail-send
 */

const path = require('path');

/** 单文件上限（字节）— 略低于常见 30MB 请求限制，留出 JSON 余量 */
const MAX_SINGLE_FILE = 7 * 1024 * 1024;
/** 全部附件合计上限 */
const MAX_TOTAL_ATTACHMENTS = 20 * 1024 * 1024;
/** 附件个数上限 */
const MAX_ATTACHMENT_COUNT = 20;

/**
 * @param {Express.Multer.File[]} files
 * @returns {{ attachments: Array<object>, errors: string[] }}
 */
function toSendGridAttachments(files) {
  const attachments = [];
  const errors = [];

  if (!files || !files.length) {
    return { attachments, errors };
  }

  if (files.length > MAX_ATTACHMENT_COUNT) {
    errors.push(`附件数量不能超过 ${MAX_ATTACHMENT_COUNT} 个`);
    return { attachments, errors };
  }

  let total = 0;
  for (const file of files) {
    const size = file.size || (file.buffer && file.buffer.length) || 0;
    const filename = sanitizeFilename(file.originalname || 'attachment');

    if (size <= 0 || !file.buffer) {
      errors.push(`附件「${filename}」为空或无法读取`);
      continue;
    }
    if (size > MAX_SINGLE_FILE) {
      errors.push(
        `附件「${filename}」超过单文件限制（${formatBytes(MAX_SINGLE_FILE)}）`
      );
      continue;
    }
    total += size;
    if (total > MAX_TOTAL_ATTACHMENTS) {
      errors.push(
        `附件总大小超过限制（${formatBytes(MAX_TOTAL_ATTACHMENTS)}）`
      );
      break;
    }

    attachments.push({
      content: file.buffer.toString('base64'),
      filename,
      type: file.mimetype || 'application/octet-stream',
      disposition: 'attachment',
    });
  }

  return { attachments, errors };
}

/**
 * @param {string} name
 * @returns {string}
 */
function sanitizeFilename(name) {
  const base = path.basename(String(name || 'attachment')).replace(/[\x00-\x1f]/g, '');
  return base.slice(0, 200) || 'attachment';
}

/**
 * @param {number} n
 * @returns {string}
 */
function formatBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

module.exports = {
  toSendGridAttachments,
  MAX_SINGLE_FILE,
  MAX_TOTAL_ATTACHMENTS,
  MAX_ATTACHMENT_COUNT,
  formatBytes,
};
