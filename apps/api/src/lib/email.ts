import nodemailer from "nodemailer";
import { redactText } from "@orrbit/shared";
import { env, isProd, smtpConfigured } from "../config/env.js";

let transporter: nodemailer.Transporter | null = null;

function getTransporter(): nodemailer.Transporter | null {
  if (!smtpConfigured) return null;
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      auth:
        env.SMTP_USER && env.SMTP_PASS
          ? { user: env.SMTP_USER, pass: env.SMTP_PASS }
          : undefined,
    });
  }
  return transporter;
}

export async function sendEmail(input: {
  to: string;
  subject: string;
  text: string;
  html?: string;
}): Promise<void> {
  const transport = getTransporter();
  if (!transport) {
    if (isProd) {
      throw new Error("SMTP is not configured");
    }
    console.info("\n[Orrbit email — development mode]");
    console.info(`To: ${input.to}`);
    console.info(`Subject: ${input.subject}`);
    console.info(redactText(input.text));
    console.info("");
    return;
  }

  await transport.sendMail({
    from: env.EMAIL_FROM,
    to: input.to,
    subject: input.subject,
    text: input.text,
    html: input.html ?? input.text,
  });
}

export function verificationLink(token: string): string {
  return `orrbit://verify-email?token=${encodeURIComponent(token)}`;
}

export function emailChangeLink(token: string): string {
  return `orrbit://confirm-email-change?token=${encodeURIComponent(token)}`;
}

export function passwordResetLink(token: string): string {
  return `orrbit://reset-password?token=${encodeURIComponent(token)}`;
}
