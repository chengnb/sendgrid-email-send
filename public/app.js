(() => {
  const form = document.getElementById('sendForm');
  const attachInput = document.getElementById('attachInput');
  const attachList = document.getElementById('attachList');
  const clearAttachBtn = document.getElementById('clearAttachBtn');
  const submitBtn = document.getElementById('submitBtn');
  const resultEl = document.getElementById('result');
  const previewBtn = document.getElementById('previewBtn');
  const previewCloseBtn = document.getElementById('previewCloseBtn');
  const previewBox = document.getElementById('previewBox');
  const previewFrame = document.getElementById('previewFrame');
  const htmlContent = document.getElementById('htmlContent');

  /** @type {File[]} */
  let attachmentFiles = [];

  function formatBytes(n) {
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  }

  function renderAttachList() {
    attachList.innerHTML = '';
    if (!attachmentFiles.length) {
      const li = document.createElement('li');
      li.className = 'empty-hint';
      li.textContent = '暂无附件';
      attachList.appendChild(li);
      return;
    }

    attachmentFiles.forEach((file, index) => {
      const li = document.createElement('li');
      const left = document.createElement('span');
      left.innerHTML = `${escapeHtml(file.name)}<span class="meta">${formatBytes(file.size)}</span>`;

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'remove';
      removeBtn.textContent = '删除';
      removeBtn.addEventListener('click', () => {
        attachmentFiles.splice(index, 1);
        renderAttachList();
      });

      li.appendChild(left);
      li.appendChild(removeBtn);
      attachList.appendChild(li);
    });
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  attachInput.addEventListener('change', () => {
    const files = Array.from(attachInput.files || []);
    for (const f of files) {
      const dup = attachmentFiles.some(
        (x) => x.name === f.name && x.size === f.size && x.lastModified === f.lastModified
      );
      if (!dup) attachmentFiles.push(f);
    }
    attachInput.value = '';
    renderAttachList();
  });

  clearAttachBtn.addEventListener('click', () => {
    attachmentFiles = [];
    renderAttachList();
  });

  previewBtn.addEventListener('click', () => {
    previewFrame.srcdoc = htmlContent.value || '<p style="color:#666">（空内容）</p>';
    previewBox.classList.remove('hidden');
    previewCloseBtn.classList.remove('hidden');
  });

  previewCloseBtn.addEventListener('click', () => {
    previewBox.classList.add('hidden');
    previewCloseBtn.classList.add('hidden');
    previewFrame.srcdoc = '';
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    resultEl.classList.add('hidden');
    resultEl.classList.remove('ok', 'err');
    submitBtn.disabled = true;
    submitBtn.innerHTML = '发送中<span class="loading-dot"></span>';

    try {
      const fd = new FormData(form);
      // FormData 不会带上我们自管的附件列表，需手动追加
      fd.delete('attachments');
      for (const file of attachmentFiles) {
        fd.append('attachments', file, file.name);
      }

      const recipientsFileInput = document.getElementById('recipientsFile');
      if (recipientsFileInput.files && recipientsFileInput.files[0]) {
        fd.set('recipientsFile', recipientsFileInput.files[0]);
      }

      const res = await fetch('/api/send', {
        method: 'POST',
        body: fd,
      });

      let data;
      try {
        data = await res.json();
      } catch {
        throw new Error(`服务器返回非 JSON（HTTP ${res.status}）`);
      }

      showResult(data, res.ok && data.ok);
    } catch (err) {
      showResult(
        {
          ok: false,
          error: err.message || String(err),
        },
        false
      );
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = '开始批量发送';
    }
  });

  function showResult(data, success) {
    resultEl.classList.remove('hidden');
    resultEl.classList.toggle('ok', success);
    resultEl.classList.toggle('err', !success);

    if (!data) {
      resultEl.innerHTML = '<h3>未知错误</h3>';
      return;
    }

    if (data.error && !data.batches) {
      resultEl.innerHTML = `<h3>发送失败</h3><p>${escapeHtml(data.error)}</p>`;
      if (data.invalidSample && data.invalidSample.length) {
        resultEl.innerHTML +=
          '<p>无效行示例：</p><ul>' +
          data.invalidSample.map((l) => `<li>${escapeHtml(l)}</li>`).join('') +
          '</ul>';
      }
      return;
    }

    const title = success ? '发送完成' : '部分或全部批次失败';
    const total = data.totalRecipients ?? '—';
    const batchSize = data.batchSize ?? '—';
    const okBatches = (data.batches || []).filter((b) => b.status === 202).length;
    const failCount = (data.failed || []).length;

    let html = `<h3>${title}</h3>`;
    html += `<p>收件人 <strong>${total}</strong> · 每批最多 ${batchSize} · 成功批次 ${okBatches} · 失败批次 ${failCount}`;
    if (data.invalidSkipped) {
      html += ` · 跳过无效行 ${data.invalidSkipped}`;
    }
    html += '</p>';

    if (data.messageSize) {
      const ms = data.messageSize;
      const human =
        ms.bytes >= 1024 * 1024 ? `${ms.mb} MB` : ms.bytes >= 1024 ? `${ms.kb} KB` : `${ms.bytes} B`;
      const sizeLabel = `${human}（${ms.bytes} bytes）`;
      const limitLabel = `${ms.limitMb} MB`;
      if (ms.withinLimit) {
        html += `<p>请求体约 <strong>${escapeHtml(String(sizeLabel))}</strong> / 限制 ${escapeHtml(
          String(limitLabel)
        )}</p>`;
      } else {
        html += `<p style="color:var(--danger)">请求体约 <strong>${escapeHtml(
          String(sizeLabel)
        )}</strong> 已超过限制 ${escapeHtml(String(limitLabel))}</p>`;
      }
    }

    if (data.failed && data.failed.length) {
      html += '<p>失败详情：</p><ul>';
      for (const f of data.failed) {
        html += `<li>批次 #${f.index}（${f.count} 人）HTTP ${f.status}：${escapeHtml(
          f.error || '未知'
        )}</li>`;
      }
      html += '</ul>';
    }

    if (data.batches && data.batches.length) {
      html += '<pre>' + escapeHtml(JSON.stringify(data.batches, null, 2)) + '</pre>';
    }

    if (data.error) {
      html += `<p>${escapeHtml(data.error)}</p>`;
    }

    resultEl.innerHTML = html;
  }

  renderAttachList();
})();
