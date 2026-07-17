/**
 * SendGrid 批量发信器 — 本地 Web 服务
 * 默认仅监听 127.0.0.1
 */

const path = require('path');
const express = require('express');
const multer = require('multer');

const {
  parseRecipientsText,
  parseRecipientsFile,
  mergeRecipients,
  isValidEmail,
} = require('./lib/recipients');
const { toSendGridAttachments } = require('./lib/attachments');
const { sendBatch, DEFAULT_BATCH_SIZE } = require('./lib/sendgrid');

const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT) || 3000;

const app = express();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 7 * 1024 * 1024,
    files: 25,
  },
});

app.use(express.static(path.join(__dirname, 'public')));

/**
 * POST /api/send
 * multipart: fromEmail, apiKey, replyTo, fromName, subject, htmlContent,
 *            recipientsText, recipientsFile?, attachments?
 */
app.post(
  '/api/send',
  upload.fields([
    { name: 'recipientsFile', maxCount: 1 },
    { name: 'attachments', maxCount: 20 },
  ]),
  async (req, res) => {
    try {
      const body = req.body || {};
      const fromEmail = String(body.fromEmail || '').trim();
      const apiKey = String(body.apiKey || '').trim();
      const replyTo = String(body.replyTo || '').trim();
      const fromName = String(body.fromName || '').trim();
      const subject = String(body.subject || '').trim();
      const htmlContent = String(body.htmlContent || '');
      const recipientsText = String(body.recipientsText || '');

      const missing = [];
      if (!fromEmail) missing.push('发件邮箱');
      if (!apiKey) missing.push('SendGrid API Key');
      if (!subject) missing.push('主题');
      if (!htmlContent.trim()) missing.push('内容');
      if (missing.length) {
        return res.status(400).json({
          ok: false,
          error: `请填写：${missing.join('、')}`,
        });
      }

      if (!isValidEmail(fromEmail)) {
        return res.status(400).json({ ok: false, error: '发件邮箱格式不正确' });
      }
      if (replyTo && !isValidEmail(replyTo)) {
        return res.status(400).json({ ok: false, error: '回信邮箱格式不正确' });
      }

      const fromText = parseRecipientsText(recipientsText);
      let fromFile = { recipients: [], invalid: [] };
      const recipientFiles = (req.files && req.files.recipientsFile) || [];
      if (recipientFiles[0] && recipientFiles[0].buffer) {
        fromFile = parseRecipientsFile(recipientFiles[0].buffer);
      }

      const recipients = mergeRecipients(fromText.recipients, fromFile.recipients);
      const invalidLines = [...fromText.invalid, ...fromFile.invalid];

      if (recipients.length === 0) {
        return res.status(400).json({
          ok: false,
          error: '没有有效收件人。请在文本框填写或上传 TXT/CSV 文件。',
          invalidLines: invalidLines.slice(0, 20),
        });
      }

      const attachFiles = (req.files && req.files.attachments) || [];
      const { attachments, errors: attachErrors } = toSendGridAttachments(attachFiles);
      if (attachErrors.length) {
        return res.status(400).json({
          ok: false,
          error: attachErrors.join('；'),
        });
      }

      const result = await sendBatch({
        apiKey,
        fromEmail,
        fromName: fromName || undefined,
        replyTo: replyTo || undefined,
        subject,
        htmlContent,
        recipients,
        attachments,
        batchSize: DEFAULT_BATCH_SIZE,
      });

      // 不记录 apiKey
      return res.status(result.ok ? 200 : 502).json({
        ...result,
        invalidSkipped: invalidLines.length,
        invalidSample: invalidLines.slice(0, 10),
      });
    } catch (err) {
      console.error('[send] error:', err.message || err);
      return res.status(500).json({
        ok: false,
        error: err.message || '服务器内部错误',
      });
    }
  }
);

app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    return res.status(400).json({
      ok: false,
      error: `上传失败：${err.message}`,
    });
  }
  if (err) {
    console.error(err);
    return res.status(500).json({ ok: false, error: err.message || '服务器错误' });
  }
  next();
});

app.listen(PORT, HOST, () => {
  console.log(`SendGrid 发信器已启动: http://${HOST}:${PORT}`);
  console.log('仅建议在本机使用。API Key 不会写入磁盘或日志。');
});
