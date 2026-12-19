import { escapeHtml, renderBaseLayout, sanitizeEmailUrl } from "./base-layout";

export interface HqPartnerWelcomeOptions {
  partnerName: string;
  email: string;
  tempPassword: string;
  loginUrl: string;
  resetPasswordUrl: string;
}

export function renderHqPartnerWelcomeEmail(options: HqPartnerWelcomeOptions): {
  html: string;
  text: string;
} {
  const safeName = escapeHtml(options.partnerName);
  const safeEmail = escapeHtml(options.email);
  const safeTempPassword = escapeHtml(options.tempPassword);
  const safeLoginUrl = sanitizeEmailUrl(options.loginUrl);
  const safeResetUrl = sanitizeEmailUrl(options.resetPasswordUrl);

  const contentHtml = `
    <h2 style="margin: 0 0 12px 0; font-size: 19px; font-weight: 700; color: #1c1917; line-height: 1.3;">
      Your Galla HQ Admin Account
    </h2>

    <p style="margin: 0 0 16px 0; font-size: 14px; line-height: 1.55; color: #44403c;">
      Hello <strong>${safeName}</strong>, your individual Partner SuperAdmin account for <strong>Galla HQ</strong> is ready. Use your own email and temporary password below to log in.
    </p>

    <div style="margin: 20px 0; padding: 18px 22px; background-color: #fafaf7; border: 1px solid #e5e4de; border-radius: 6px;">
      <p style="margin: 0 0 8px 0; font-size: 13px; font-weight: 600; color: #1c1917;">
        Admin Login Credentials:
      </p>
      <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="font-size: 13px; line-height: 1.7; color: #44403c;">
        <tr>
          <td style="width: 145px; color: #78716c;">HQ Portal:</td>
          <td><a href="${safeLoginUrl}" style="color: #B83A5D; text-decoration: underline;">${safeLoginUrl}</a></td>
        </tr>
        <tr>
          <td style="color: #78716c;">Login Email:</td>
          <td><strong>${safeEmail}</strong></td>
        </tr>
        <tr>
          <td style="color: #78716c;">Temporary Password:</td>
          <td><code style="font-family: monospace; background: #f0efe9; padding: 3px 8px; border-radius: 4px; font-weight: 700; font-size: 13.5px;">${safeTempPassword}</code></td>
        </tr>
      </table>
    </div>

    <div style="margin: 26px 0; text-align: left;">
      <a href="${safeResetUrl}" style="display: inline-block; padding: 12px 24px; background-color: #B83A5D; color: #ffffff; text-decoration: none; border-radius: 6px; font-weight: 600; font-size: 13.5px;">
        Log In &amp; Reset Password &rarr;
      </a>
    </div>

    <p style="margin: 0 0 10px 0; font-size: 13px; line-height: 1.55; color: #57534e;">
      <strong>Privacy Notice:</strong> On your first login, Galla HQ will ask you to set your own private password right away so nobody else has access to your account password. Every action in HQ is logged under your name in the shared Activity Audit Log.
    </p>
  `;

  const html = renderBaseLayout({
    title: "Your Galla HQ Partner Account",
    previewText: `Sign in to Galla HQ (${options.email}) and set your personal password.`,
    salonName: "Galla HQ · FourierTech",
    contentHtml,
  });

  const text = [
    `Galla HQ Partner Admin Access`,
    ``,
    `Hello ${options.partnerName},`,
    `Your individual Galla HQ Partner SuperAdmin account has been created.`,
    ``,
    `Portal: ${options.loginUrl}`,
    `Login Email: ${options.email}`,
    `Temporary Password: ${options.tempPassword}`,
    ``,
    `Log In & Reset Password: ${options.resetPasswordUrl}`,
    ``,
    `On your first login, please set your own private password immediately so no one else knows your credentials.`,
    ``,
    `— Galla HQ | FourierTech`,
  ].join("\n");

  return { html, text };
}
