// Membership lifecycle email renderers: welcome, monthly reminder, access-locked.
// Reuses the dark "neon night" house style from digest.ts via its exported helpers.
// Nothing sends here — Task 10 handles delivery.

import { esc, shell, section, label } from "../digest";

// ---- constants (mirror digest.ts palette for inline snippets) ---------------
const NAVY = "#00e5ff";
const RED = "#ff2d55";
const INK = "#f2f6ff";
const MUTED = "#8b93b8";
const BODY = "#c3cae2";
const LINE = "#1c2443";
const BG = "#11182e";
const FONT = "font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;";

// ---- paymentBox -------------------------------------------------------------
// Renders the standing-order payment table. Values come from `bank`
// ({ name, sort, account }) and the passed `reference` string.
// If bank is absent (not yet configured) a neutral placeholder row is shown.
export function paymentBox(reference: string, bank: any): string {
  if (!bank || !bank.account) {
    return `<div style="${FONT}font-size:13px;color:${MUTED};padding:14px 0">
      Your coach will confirm payment details shortly.
    </div>`;
  }
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BG};border:1px solid ${LINE};border-radius:12px">
    <tr><td style="padding:18px 22px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="${FONT}font-size:13px;color:${BODY}">
        <tr><td style="padding:5px 0;color:${MUTED}">Account name</td><td align="right" style="padding:5px 0;color:${INK};font-weight:700">${esc(bank.name)}</td></tr>
        <tr><td style="padding:5px 0;color:${MUTED}">Sort code</td><td align="right" style="padding:5px 0;color:${INK};font-weight:700">${esc(bank.sort)}</td></tr>
        <tr><td style="padding:5px 0;color:${MUTED}">Account number</td><td align="right" style="padding:5px 0;color:${INK};font-weight:700">${esc(bank.account)}</td></tr>
        <tr><td style="padding:5px 0;color:${MUTED}">Amount</td><td align="right" style="padding:5px 0;color:${INK};font-weight:700">£10 / month</td></tr>
        <tr><td style="padding:5px 0;color:${MUTED}">Reference</td><td align="right" style="padding:5px 0;color:${NAVY};font-weight:700">${esc(reference)}</td></tr>
      </table>
    </td></tr>
  </table>`;
}

// ---- renderWelcomeEmail -----------------------------------------------------
export function renderWelcomeEmail(client: any, programmeName: string | null, settings: any): string {
  const firstName = esc(client.name.split(/\s+/)[0]);
  const reference = client.name.toUpperCase();
  const bank = settings?.bank;
  const whatsapp = settings?.whatsapp;

  const intro = section(
    `<div style="${FONT}font-size:14px;line-height:1.75;color:${BODY}">
      Great to have you with us. Social Training Club is a coach-led online training club — programmes built around your life,
      a video for every movement, weekly club tests and a leaderboard that keeps you honest. Everything below gets you up and running.
    </div>`,
  );

  const getStarted = section(
    label("1 · GET STARTED") +
    `<div style="${FONT}font-size:14px;line-height:1.75;color:${BODY};margin-bottom:18px">
      Sign in at <a href="https://socialtrainingclub.uk" style="color:${NAVY};text-decoration:none">socialtrainingclub.uk</a>
      with your email and the password you chose when you joined. That's your member workspace — your programme, logging and progress all live there.
    </div>
    <table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="background:${NAVY};border-radius:10px">
      <a href="https://socialtrainingclub.uk" style="display:inline-block;padding:13px 26px;${FONT}font-size:13px;font-weight:800;color:#05060d;text-decoration:none">Open the club &nbsp;→</a>
    </td></tr></table>`,
    "4px 36px 26px",
  );

  const whatsInside = section(
    label("2 · WHAT'S INSIDE") +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="${FONT}font-size:13.5px;line-height:1.5;color:${BODY}">
      <tr><td style="padding:7px 0;border-bottom:1px solid ${LINE}"><span style="color:${NAVY};font-weight:800">Programmes</span> — coach-built blocks with sets, reps, tempo and rest.</td></tr>
      <tr><td style="padding:7px 0;border-bottom:1px solid ${LINE}"><span style="color:${NAVY};font-weight:800">A video for every exercise</span> — tap any movement for the demo and cues.</td></tr>
      <tr><td style="padding:7px 0;border-bottom:1px solid ${LINE}"><span style="color:${NAVY};font-weight:800">Weekly club tests &amp; leaderboard</span> — three tests rotate every Monday. Log them, climb the board.</td></tr>
      <tr><td style="padding:7px 0;border-bottom:1px solid ${LINE}"><span style="color:${NAVY};font-weight:800">Nutrition</span> — daily calorie &amp; macro targets, meal and water logging.</td></tr>
      <tr><td style="padding:7px 0;border-bottom:1px solid ${LINE}"><span style="color:${NAVY};font-weight:800">Check-ins with your coach</span> — message any time; your coach sees your training.</td></tr>
      <tr><td style="padding:7px 0"><span style="color:${NAVY};font-weight:800">Victor</span> — your in-app AI training assistant for quick questions.</td></tr>
    </table>`,
    "4px 36px 22px",
  );

  const programmeRow = programmeName
    ? `<div style="${FONT}font-size:13px;color:${BODY};margin-top:14px">
        Your starting programme: <strong style="color:${INK}">${esc(programmeName)}</strong>
      </div>`
    : "";

  const membership = section(
    label("3 · YOUR MEMBERSHIP — £10 / MONTH") +
    `<div style="${FONT}font-size:14px;line-height:1.75;color:${BODY};margin-bottom:16px">
      Please set up a <strong style="color:${INK}">£10 per month standing order</strong> to keep your membership active.
      Use your own name as the payment reference so we can match it to you.
    </div>` +
    paymentBox(reference, bank) +
    `<div style="${FONT}font-size:11.5px;line-height:1.6;color:${MUTED};margin-top:12px">
      No contract — cancel any time by stopping the standing order. If a payment is missed we'll send a friendly reminder; access pauses only if it stays unpaid.
    </div>` +
    programmeRow,
    "4px 36px 26px",
  );

  const whatsappSection = whatsapp
    ? section(
        label("4 · JOIN THE WHATSAPP GROUP") +
        `<div style="${FONT}font-size:14px;line-height:1.75;color:${BODY};margin-bottom:18px">
          The club lives on WhatsApp too — accountability, wins, the odd bit of banter, and first word on challenges. Come and say hello.
        </div>
        <table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="background:${BG};border:1px solid ${RED};border-radius:10px">
          <a href="${esc(whatsapp)}" style="display:inline-block;padding:13px 26px;${FONT}font-size:13px;font-weight:800;color:${RED};text-decoration:none">Join the WhatsApp group &nbsp;→</a>
        </td></tr></table>`,
        "4px 36px 26px",
      )
    : "";

  const support = section(
    label("NEED A HAND?") +
    `<div style="${FONT}font-size:14px;line-height:1.75;color:${BODY}">
      Just reply to this email — it comes straight to your coach. We're glad you're here.
    </div>`,
    "4px 36px 28px",
  );

  const body = intro + getStarted + whatsInside + membership + whatsappSection + support;

  return shell(
    `Welcome to Social Training Club — how to get started, your membership and the club WhatsApp.`,
    `Welcome to the club, ${firstName}.`,
    `You're in. Here's everything you need to start training.`,
    body,
  );
}

// ---- renderReminderEmail ----------------------------------------------------
export function renderReminderEmail(client: any, settings: any): string {
  const firstName = esc(client.name.split(/\s+/)[0]);
  const reference = client.name.toUpperCase();
  const bank = settings?.bank;

  const body =
    section(
      `<div style="${FONT}font-size:14px;line-height:1.75;color:${BODY}">
        Hi ${firstName}, just a friendly nudge — your £10 monthly membership payment is due.
        If you've already set up a standing order, no action needed; it'll come through automatically.
        If you haven't yet, the details are below.
      </div>`,
    ) +
    section(
      label("STANDING ORDER DETAILS") +
      paymentBox(reference, bank),
      "4px 36px 26px",
    ) +
    section(
      `<div style="${FONT}font-size:13px;line-height:1.75;color:${MUTED}">
        Questions? Just reply to this email and your coach will help.
      </div>`,
      "4px 36px 24px",
    );

  return shell(
    `£10 membership payment due — standing order details inside.`,
    `Membership reminder, ${firstName}.`,
    `Your £10 monthly payment is due.`,
    body,
  );
}

// ---- renderLockedEmail ------------------------------------------------------
export function renderLockedEmail(client: any, settings: any): string {
  const firstName = esc(client.name.split(/\s+/)[0]);
  const reference = client.name.toUpperCase();
  const bank = settings?.bank;

  const body =
    section(
      `<div style="${FONT}font-size:14px;line-height:1.75;color:${BODY}">
        Hi ${firstName}, your club access has been temporarily <strong style="color:${INK}">paused</strong> as we haven't received your £10 membership payment.
        Don't worry — it's easy to restore. Set up (or reactivate) your standing order using the details below and your access will be turned back on within 24 hours of us receiving the payment.
      </div>`,
    ) +
    section(
      label("RESTORE YOUR ACCESS — STANDING ORDER DETAILS") +
      paymentBox(reference, bank) +
      `<div style="${FONT}font-size:11.5px;line-height:1.6;color:${MUTED};margin-top:12px">
        Once we confirm your payment your account will be reactivated and you'll receive a confirmation email.
      </div>`,
      "4px 36px 26px",
    ) +
    section(
      `<div style="${FONT}font-size:14px;line-height:1.75;color:${BODY}">
        Any questions, just reply to this email — your coach will get back to you.
      </div>`,
      "4px 36px 24px",
    );

  return shell(
    `Your club access is paused — here's how to restore it.`,
    `Your access is paused, ${firstName}.`,
    `Restore your membership in one step.`,
    body,
  );
}
