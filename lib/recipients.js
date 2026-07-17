/**
 * 收件人解析与校验
 * 支持：纯邮箱、Name <email>、CSV/TXT 中含 @ 的字段
 */

const EMAIL_RE =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

/**
 * @param {string} email
 * @returns {boolean}
 */
function isValidEmail(email) {
  if (!email || typeof email !== 'string') return false;
  const trimmed = email.trim();
  if (trimmed.length > 254) return false;
  return EMAIL_RE.test(trimmed);
}

/**
 * 解析单行：支持 "user@ex.com" 或 "Name <user@ex.com>" 或 CSV 单元格
 * @param {string} line
 * @returns {{ email: string, name?: string } | null}
 */
function parseRecipientLine(line) {
  if (!line || typeof line !== 'string') return null;
  let raw = line.trim();
  if (!raw || raw.startsWith('#') || raw.startsWith('//')) return null;

  // 去掉常见 CSV 引号
  if (
    (raw.startsWith('"') && raw.endsWith('"')) ||
    (raw.startsWith("'") && raw.endsWith("'"))
  ) {
    raw = raw.slice(1, -1).trim();
  }

  // Name <email@domain.com>
  const angle = raw.match(/^(.*?)\s*<\s*([^>]+)\s*>\s*$/);
  if (angle) {
    const name = angle[1].replace(/^["']|["']$/g, '').trim();
    const email = angle[2].trim();
    if (!isValidEmail(email)) return null;
    return name ? { email: email.toLowerCase(), name } : { email: email.toLowerCase() };
  }

  // 整行是邮箱
  if (isValidEmail(raw)) {
    return { email: raw.toLowerCase() };
  }

  // CSV：按逗号/分号/制表符拆分，逐段校验（不递归，避免栈溢出）
  if (/[,;\t]/.test(raw)) {
    const parts = raw.split(/[,;\t]/).map((p) => p.trim().replace(/^["']|["']$/g, ''));
    for (const part of parts) {
      if (!part) continue;
      const anglePart = part.match(/^(.*?)\s*<\s*([^>]+)\s*>\s*$/);
      if (anglePart) {
        const name = anglePart[1].replace(/^["']|["']$/g, '').trim();
        const email = anglePart[2].trim();
        if (isValidEmail(email)) {
          return name
            ? { email: email.toLowerCase(), name }
            : { email: email.toLowerCase() };
        }
      }
      if (isValidEmail(part)) {
        return { email: part.toLowerCase() };
      }
    }
  }

  // 从文本中提取邮箱
  const found = raw.match(
    /[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+/
  );
  if (found && isValidEmail(found[0])) {
    return { email: found[0].toLowerCase() };
  }

  return null;
}

/**
 * 从多行文本解析收件人列表（去重，保留首次出现的 name）
 * @param {string} text
 * @returns {{ recipients: Array<{email: string, name?: string}>, invalid: string[] }}
 */
function parseRecipientsText(text) {
  const recipients = [];
  const invalid = [];
  const seen = new Set();

  if (!text || typeof text !== 'string') {
    return { recipients, invalid };
  }

  const lines = text.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('//')) continue;

    const parsed = parseRecipientLine(trimmed);
    if (!parsed) {
      invalid.push(trimmed);
      continue;
    }
    if (seen.has(parsed.email)) continue;
    seen.add(parsed.email);
    recipients.push(parsed);
  }

  return { recipients, invalid };
}

/**
 * 从上传文件 Buffer 解析（UTF-8，可选 BOM）
 * @param {Buffer} buffer
 * @returns {{ recipients: Array<{email: string, name?: string}>, invalid: string[] }}
 */
function parseRecipientsFile(buffer) {
  if (!buffer || !buffer.length) {
    return { recipients: [], invalid: [] };
  }
  let text = buffer.toString('utf8');
  if (text.charCodeAt(0) === 0xfeff) {
    text = text.slice(1);
  }
  return parseRecipientsText(text);
}

/**
 * 合并多路收件人并去重
 * @param {...Array<{email: string, name?: string}>} lists
 * @returns {Array<{email: string, name?: string}>}
 */
function mergeRecipients(...lists) {
  const seen = new Set();
  const result = [];
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (!item || !item.email) continue;
      const email = String(item.email).toLowerCase().trim();
      if (!isValidEmail(email) || seen.has(email)) continue;
      seen.add(email);
      const entry = { email };
      if (item.name && String(item.name).trim()) {
        entry.name = String(item.name).trim();
      }
      result.push(entry);
    }
  }
  return result;
}

module.exports = {
  isValidEmail,
  parseRecipientLine,
  parseRecipientsText,
  parseRecipientsFile,
  mergeRecipients,
};
