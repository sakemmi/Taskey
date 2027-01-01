import nodemailer from 'nodemailer';

export interface Mailer {
  sendPasswordReset(to: string, resetUrl: string): Promise<void>;
}

export interface SmtpOptions {
  host: string;
  port: number;
  secure: boolean;
  user?: string;
  pass?: string;
  from: string;
}

export function createSmtpMailer(options: SmtpOptions): Mailer {
  const transporter = nodemailer.createTransport({
    host: options.host,
    port: options.port,
    secure: options.secure,
    auth: options.user ? { user: options.user, pass: options.pass ?? '' } : undefined,
  });
  return {
    async sendPasswordReset(to: string, resetUrl: string): Promise<void> {
      const text = [
        'Здравствуйте!',
        '',
        'Вы запросили сброс пароля в Taskey. Ссылка действует 30 минут:',
        resetUrl,
        '',
        'Если вы не запрашивали сброс, просто проигнорируйте это письмо.',
      ].join('\n');
      const escapedUrl = resetUrl.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
      const html = [
        '<div style="font-family:Arial,sans-serif;line-height:1.6;color:#17231d">',
        '<h2 style="margin:0 0 12px">Сброс пароля в Taskey</h2>',
        '<p>Вы запросили сброс пароля. Ссылка действует 30 минут.</p>',
        `<p><a href="${escapedUrl}" style="display:inline-block;background:#1c5b46;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">Задать новый пароль</a></p>`,
        '<p style="color:#5f6f66">Если вы не запрашивали сброс, просто проигнорируйте это письмо.</p>',
        '</div>',
      ].join('');
      await transporter.sendMail({
        from: options.from,
        to,
        subject: 'Сброс пароля в Taskey',
        text,
        html,
      });
    },
  };
}
