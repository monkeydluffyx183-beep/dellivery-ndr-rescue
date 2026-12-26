let activeConvId = null;

async function api(url, opts = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
  });
  return res.json();
}

async function refreshMetrics() {
  const m = await api('/api/metrics');
  document.getElementById('mContacted').textContent = m.contacted;
  document.getElementById('mResolved').textContent = m.resolved;
  document.getElementById('mRescuedPct').textContent = `${m.rescued_pct}%`;
  document.getElementById('mRtoSaved').textContent = `₹${m.rto_saved_inr}`;
  document.getElementById('mTtr').textContent = `${m.median_ttr_minutes}m`;
  document.getElementById('mCost').textContent = `₹${m.cost_per_rescued_inr}`;
}

async function refreshQueue() {
  const params = new URLSearchParams();
  const q = document.getElementById('searchInput').value.trim();
  const status = document.getElementById('statusFilter').value;
  const reason = document.getElementById('reasonFilter').value;
  const lang = document.getElementById('langFilter').value;
  if (q) params.set('q', q);
  if (status) params.set('status', status);
  if (reason) params.set('reason_code', reason);
  if (lang) params.set('language', lang);

  const { items } = await api('/api/conversations?' + params.toString());
  const list = document.getElementById('queueList');
  if (!items.length) {
    list.innerHTML = '<div class="empty-state">No conversations match filters.</div>';
    return;
  }
  list.innerHTML = items
    .map(
      (c) => `
    <div class="queue-item ${c.id === activeConvId ? 'active' : ''}" data-id="${c.id}">
      <div class="qi-top">
        <span>${c.awb} · ${c.ndr.brand}</span>
        <span class="badge ${c.status}">${c.status}</span>
      </div>
      <div class="qi-sub">
        <span>${c.ndr.customer.name} (${c.language})</span>
        <span>${c.ndr.reason_code.replace(/_/g, ' ')}</span>
      </div>
    </div>`
    )
    .join('');

  list.querySelectorAll('.queue-item').forEach((el) => {
    el.addEventListener('click', () => loadConversation(el.dataset.id));
  });
}

async function loadConversation(id) {
  activeConvId = id;
  const { conversation: c } = await api(`/api/conversations/${id}`);
  document.getElementById('chatCustomer').textContent = `${c.ndr.customer.name} · ${c.awb}`;
  document.getElementById('chatMeta').textContent = `${c.ndr.brand} | ${c.ndr.reason_code} | Lang: ${c.language} | ₹${c.ndr.cod_amount} ${c.ndr.payment_mode}`;
  document.getElementById('chatActions').style.display = 'flex';
  document.getElementById('chatComposer').style.display = 'block';

  const takeoverBtn = document.getElementById('takeoverBtn');
  takeoverBtn.textContent = c.human_takeover ? 'Hand Back to AI' : 'Human Takeover';

  const msgBox = document.getElementById('chatMessages');
  msgBox.innerHTML = c.messages
    .map(
      (m) => `
    <div class="msg ${m.sender}">
      <div>${escapeHtml(m.text)}</div>
      <div class="msg-meta">${m.sender.toUpperCase()} · ${new Date(m.timestamp).toLocaleTimeString()}</div>
    </div>`
    )
    .join('');
  msgBox.scrollTop = msgBox.scrollHeight;

  document.getElementById('shipmentCard').innerHTML = `
    <div><b>AWB:</b> ${c.awb}</div>
    <div><b>Status:</b> ${c.status}</div>
    <div><b>Outcome:</b> ${c.final_outcome ?? (c.pending_outcome ? 'Pending: ' + c.pending_outcome.action : '—')}</div>
    <div><b>Address:</b> ${c.ndr.address.line1}, ${c.ndr.address.city} (${c.ndr.address.pincode})</div>
    <div><b>Reminders:</b> ${c.reminders_sent} | <b>Voice Call:</b> ${c.voice_call_triggered ? 'Queued' : 'No'}</div>
  `;

  document.getElementById('timelineList').innerHTML = c.timeline
    .slice()
    .reverse()
    .map(
      (t) => `
    <div class="tl-item">
      <div class="tl-type">${t.type}</div>
      <div>${escapeHtml(t.summary)}</div>
      <div class="tl-time">${new Date(t.timestamp).toLocaleTimeString()}</div>
    </div>`
    )
    .join('');

  refreshQueue();
}

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

document.getElementById('seedBtn').addEventListener('click', async () => {
  await api('/api/demo/seed', { method: 'POST' });
  await refreshQueue();
  await refreshMetrics();
});

document.getElementById('pollBtn').addEventListener('click', async () => {
  const key = document.getElementById('tmsKeyInput').value.trim();
  const res = await api('/api/tms/poll', { method: 'POST', body: JSON.stringify({ tms_api_key: key || undefined }) });
  if (res.error) alert(res.error);
  await refreshQueue();
  await refreshMetrics();
});

document.getElementById('chatForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!activeConvId) return;
  const input = document.getElementById('chatInput');
  const text = input.value.trim();
  if (!text) return;
  input.value = '';
  const mode = document.querySelector('input[name="senderMode"]:checked').value;
  const endpoint = mode === 'ops' ? 'ops-message' : 'customer-message';
  await api(`/api/conversations/${activeConvId}/${endpoint}`, {
    method: 'POST',
    body: JSON.stringify({ text }),
  });
  await loadConversation(activeConvId);
  await refreshMetrics();
});

document.getElementById('takeoverBtn').addEventListener('click', async () => {
  if (!activeConvId) return;
  await api(`/api/conversations/${activeConvId}/takeover`, { method: 'POST', body: '{}' });
  await loadConversation(activeConvId);
  await refreshMetrics();
});

document.getElementById('reminderBtn').addEventListener('click', async () => {
  if (!activeConvId) return;
  await api(`/api/conversations/${activeConvId}/reminder`, { method: 'POST' });
  await loadConversation(activeConvId);
  await refreshMetrics();
});

document.getElementById('voiceBtn').addEventListener('click', async () => {
  if (!activeConvId) return;
  const res = await api(`/api/conversations/${activeConvId}/voice-call`, { method: 'POST' });
  alert('Outbound Voice Call Queued!\n\nScript:\n' + res.voice_script);
  await loadConversation(activeConvId);
});

document.getElementById('brandsBtn').addEventListener('click', async () => {
  const { brands } = await api('/api/brands');
  document.getElementById('brandsBody').innerHTML = `
    <table>
      <thead><tr><th>Brand</th><th>Tone</th><th>Allowed Actions</th><th>RTO Loss</th></tr></thead>
      <tbody>
        ${brands.map((b) => `<tr><td>${b.brand}</td><td>${b.tone}</td><td>${b.allowedActions.join(', ')}</td><td>₹${b.rtoLossInr}</td></tr>`).join('')}
      </tbody>
    </table>`;
  document.getElementById('brandsModal').showModal();
});
document.getElementById('closeBrandsBtn').addEventListener('click', () => document.getElementById('brandsModal').close());

['searchInput', 'statusFilter', 'reasonFilter', 'langFilter'].forEach((id) => {
  document.getElementById(id).addEventListener('input', refreshQueue);
  document.getElementById(id).addEventListener('change', refreshQueue);
});

refreshQueue();
refreshMetrics();
