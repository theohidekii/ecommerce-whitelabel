import { createTransport } from "nodemailer";

export function smtpConfigFromEnv(env: Record<string, string | undefined>) {
  if (!env.SMTP_HOST || !env.SMTP_FROM) return null;
  const port = Number(env.SMTP_PORT) || 587;
  return {
    host: env.SMTP_HOST,
    port,
    secure: port === 465,
    from: env.SMTP_FROM,
    ...(env.SMTP_USER ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD ?? "" } } : {}),
  };
}

export function createMailer({ from, ...transport }: NonNullable<ReturnType<typeof smtpConfigFromEnv>>) {
  const mailer = createTransport(transport);
  return {
    async send(message: { to: string; subject: string; text: string; html: string }) {
      await mailer.sendMail({ from, ...message });
    },
  };
}
