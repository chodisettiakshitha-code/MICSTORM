export function downloadDataUrl(dataUrl, filename) {
  if (!dataUrl) return;
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

export function downloadReceiptHtml(reg) {
  const esc = (v) =>
    String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>MIC STORM 2027 Receipt - ${esc(reg.registrationId)}</title>
  <style>
    body { font-family: Inter, Arial, sans-serif; background: #f8fafc; color: #0f172a; margin: 0; padding: 32px; }
    .card { max-width: 720px; margin: 0 auto; background: #ffffff; border: 2px solid #040b1f; border-radius: 14px; overflow: hidden; }
    .head { background: linear-gradient(120deg, #040b1f, #0b1a40); color: #ffffff; padding: 24px 28px; display: flex; justify-content: space-between; align-items: center; }
    .badge { background: #ff9500; color: #040b1f; font-weight: 700; font-size: 12px; padding: 6px 12px; border-radius: 999px; }
    .body { padding: 24px 28px; }
    table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 14px; }
    td { padding: 9px 6px; border-bottom: 1px solid #e2e8f0; }
    td.k { color: #64748b; width: 42%; font-weight: 600; }
    .qr-wrap { text-align: center; margin-top: 22px; padding: 18px; background: #f1f5f9; border-radius: 10px; }
    .qr-wrap img { width: 180px; height: 180px; }
    .foot { background: #f1f5f9; padding: 14px 28px; font-size: 12px; color: #475569; text-align: center; }
  </style>
</head>
<body>
  <div class="card">
    <div class="head">
      <div>
        <div style="font-size:11px;letter-spacing:2px;color:#38d2ff;font-weight:700;">MIC COLLEGE OF TECHNOLOGY × DEVNOVATE</div>
        <h1 style="margin:6px 0 2px;font-size:24px;">MIC STORM 2027</h1>
        <div style="font-size:12px;color:#cbd5e1;">Official Hackathon Registration Receipt</div>
      </div>
      <div class="badge">${esc(reg.paymentStatus)}</div>
    </div>
    <div class="body">
      <table>
        <tr><td class="k">Registration ID</td><td style="font-family:monospace;font-weight:700;font-size:16px;">${esc(reg.registrationId)}</td></tr>
        <tr><td class="k">Team Name</td><td>${esc(reg.teamName)}</td></tr>
        <tr><td class="k">College</td><td>${esc(reg.collegeName)} (${esc(reg.collegeCategory)})</td></tr>
        <tr><td class="k">Department & Year</td><td>${esc(reg.department)} • ${esc(reg.yearOfStudy)}</td></tr>
        <tr><td class="k">Selected Domain</td><td><strong>${esc(reg.domain)}</strong></td></tr>
        <tr><td class="k">Team Leader</td><td>${esc(reg.teamLeaderName || reg.teamLeader?.fullName)}</td></tr>
        ${reg.secondMemberName || reg.secondMember?.fullName ? `<tr><td class="k">Second Member</td><td>${esc(reg.secondMemberName || reg.secondMember?.fullName)}</td></tr>` : ''}
        <tr><td class="k">Participants</td><td>${esc(reg.participantCount)}</td></tr>
        <tr><td class="k">Registration Fee</td><td><strong>₹${esc(reg.registrationFee)}</strong></td></tr>
        <tr><td class="k">Registration Status</td><td>${esc(reg.registrationStatus)}</td></tr>
        <tr><td class="k">Registered On</td><td>${esc(new Date(reg.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }))} IST</td></tr>
      </table>
      ${
        reg.qrCodeDataUrl
          ? `<div class="qr-wrap">
              <img src="${reg.qrCodeDataUrl}" alt="Verification QR" />
              <div style="margin-top:8px;font-size:12px;color:#334155;">Scan this unique pass at the MIC STORM 2027 check-in desk.</div>
            </div>`
          : ''
      }
    </div>
    <div class="foot">
      MIC College of Technology, Kanchikacherla, NTR District, Andhra Pradesh – 521180 | Timing: 9:00 AM – 4:00 PM (6 Hours)<br/>
      Coordinators: B. Mahesh (8341457479) • B. Pavan (9347805071)
    </div>
  </div>
</body>
</html>`;

  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${reg.registrationId}-Receipt.html`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
