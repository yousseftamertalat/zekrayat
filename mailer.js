'use strict';

/**
 * One outbound email, sent through whichever provider the deployment has a key
 * for. Nothing here invents a sender: without a key there is no sender, and
 * `ready` is false so the caller can keep the feature off rather than promise
 * an email it cannot send.
 *
 * Resend is the default because it needs no card and its free tier covers a
 * class joining in one evening. The interface is one function so another
 * provider is a few lines, not a rewrite.
 */

const KEY = process.env.RESEND_API_KEY || '';
const BREVO = process.env.BREVO_API_KEY || '';
// Staging and the test suite need the switch on without a letter leaving the
// building. Nothing is sent, and the caller is told it was a dry run.
const DRY = process.env.MAIL_DRY_RUN === '1';
const FROM = process.env.MAIL_FROM || 'ذكرياتنا <onboarding@resend.dev>';
const REPLY_TO = process.env.MAIL_REPLY_TO || '';
const provider = DRY ? 'dry' : BREVO ? 'brevo' : KEY ? 'resend' : '';
const ready = Boolean(provider);

// "ذكرياتنا <no-reply@example.com>" -> { name: 'ذكرياتنا', email: 'no-reply@example.com' }
function splitFrom(value) {
  const m = String(value).match(/^\s*(.*?)\s*<([^>]+)>\s*$/);
  if (m) return { name: m[1] || 'ذكرياتنا', email: m[2] };
  return { name: 'ذكرياتنا', email: String(value).trim() };
}

function verificationEmail({ name, link }) {
  const hi = name ? `أهلاً ${name}،` : 'أهلاً،';
  const text = [
    hi,
    '',
    'اضغط اللينك ده عشان تأكد إيميلك في ذكرياتنا:',
    link,
    '',
    'اللينك صالح ٢٤ ساعة وبيتستخدم مرة واحدة.',
    'لو مش إنت اللي طلبته، متعملش حاجة والإيميل ده مش هيأكد حاجة.',
  ].join('\n');
  const html = `<!doctype html><html dir="rtl" lang="ar"><body style="margin:0;background:#f6f3ef;padding:32px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Tahoma,sans-serif">
  <table role="presentation" width="100%" style="max-width:480px;margin:0 auto;background:#fff;border-radius:20px;padding:28px 24px">
    <tr><td style="font-size:20px;font-weight:700;color:#1b1430;padding-bottom:12px">ذكرياتنا</td></tr>
    <tr><td style="font-size:15px;color:#3c3550;line-height:1.7">${hi}<br>اضغط الزرار ده عشان تأكد إيميلك، وبعدها تقدر تقبل عزومات أصحابك.</td></tr>
    <tr><td style="padding:22px 0"><a href="${link}" style="display:inline-block;background:#7c3aed;color:#fff;text-decoration:none;padding:13px 26px;border-radius:999px;font-weight:600">أكد الإيميل</a></td></tr>
    <tr><td style="font-size:12px;color:#6f6862;line-height:1.7">اللينك صالح ٢٤ ساعة وبيتستخدم مرة واحدة.<br>لو مش إنت اللي طلبته، متعملش حاجة.</td></tr>
  </table></body></html>`;
  return { subject: 'أكد إيميلك في ذكرياتنا', text, html };
}

async function sendVerification({ to, name, link }) {
  const { subject, text, html } = verificationEmail({ name, link });
  if (!ready) {
    console.log('[mail] no provider configured; verification link for', to, 'is', link);
    return { sent: false, reason: 'no-provider' };
  }
  if (DRY) {
    console.log('[mail] dry run; verification link for', to, 'is', link);
    return { sent: true, dry: true };
  }
  if (provider === 'brevo') {
    const sender = splitFrom(FROM);
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': BREVO, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sender,
        to: [{ email: to }],
        subject,
        htmlContent: html,
        textContent: text,
        ...(REPLY_TO ? { replyTo: { email: REPLY_TO } } : {}),
      }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`brevo ${res.status}: ${detail.slice(0, 300)}`);
    }
    return { sent: true };
  }
  const body = { from: FROM, to: [to], subject, text, html };
  if (REPLY_TO) body.reply_to = REPLY_TO;
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`resend ${res.status}: ${detail.slice(0, 300)}`);
  }
  return { sent: true };
}

module.exports = { ready, provider, from: FROM, sendVerification };
