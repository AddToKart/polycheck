import { firstNameOf } from './activation-email'

export interface MfaCodeEmailInput {
  fullName: string
  code: string
  validMinutes: number
  institutionName?: string
}

const escapeHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** A sign-in code and nothing else: no link (so it cannot be phished into a fake page), no account details. */
export function buildMfaCodeEmail({ fullName, code, validMinutes, institutionName }: MfaCodeEmailInput) {
  const name = firstNameOf(fullName)
  const system = institutionName ? `the ${institutionName} attendance system` : "your institution's attendance system"
  const subject = `Your PolyCheck sign-in code: ${code}`
  const text = [
    `Hi ${name},`,
    '',
    `Your sign-in code for PolyCheck, ${system}, is:`,
    '',
    code,
    '',
    `It works once and expires in ${validMinutes} minutes. Type it on the sign-in screen.`,
    '',
    'If you are not signing in right now, someone may know your password: change it as soon as you can.',
  ].join('\n')
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f6f6f6;font-family:Arial,Helvetica,sans-serif;color:#1a1a1a">
<table role="presentation" width="100%" style="max-width:520px;margin:0 auto;background:#ffffff;border-top:4px solid #7B1113"><tr><td style="padding:24px">
<h1 style="margin:0 0 16px;font-size:20px;color:#7B1113">Your sign-in code</h1>
<p style="margin:0 0 12px;font-size:15px;line-height:1.5">Hi ${escapeHtml(name)},</p>
<p style="margin:0 0 16px;font-size:15px;line-height:1.5">Your sign-in code for PolyCheck, ${escapeHtml(system)}, is:</p>
<p style="margin:0 0 20px;font-size:32px;font-weight:bold;letter-spacing:6px;color:#7B1113">${escapeHtml(code)}</p>
<p style="margin:0 0 8px;font-size:13px;line-height:1.5;color:#555">It works once and expires in ${validMinutes} minutes. Type it on the sign-in screen.</p>
<p style="margin:16px 0 0;font-size:12px;color:#777">If you are not signing in right now, someone may know your password: change it as soon as you can.</p>
</td></tr></table></body></html>`
  return { subject, text, html }
}
