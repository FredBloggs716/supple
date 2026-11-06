import { describe, it, expect } from "vitest";
import { renderWelcomeEmail, renderReminderEmail, renderLockedEmail } from "../src/emails/membership";

const client = { name: "Dean Bradley", email: "dean@example.com" };
const settings = {
  whatsapp: "https://chat.whatsapp.com/abc",
  bank: { name: "StrainingC", sort: "00-00-00", account: "12345678" },
};

describe("membership emails", () => {
  it("welcome email contains member name, site, £10, programme, whatsapp", () => {
    const html = renderWelcomeEmail(client, "Foundations & Control", settings);
    expect(html).toContain("Dean");
    expect(html).toContain("socialtrainingclub.uk");
    expect(html).toContain("£10");
    expect(html).toContain("Foundations &amp; Control");
    expect(html).toContain("https://chat.whatsapp.com/abc");
  });

  it("reminder email contains £10 and member name", () => {
    const html = renderReminderEmail(client, settings);
    expect(html).toContain("£10");
    expect(html).toContain("Dean");
  });

  it("locked email contains 'paused'", () => {
    const html = renderLockedEmail(client, settings);
    expect(html).toContain("paused");
  });

  it("none of the emails contain admin@lghowsonltd", () => {
    const welcome = renderWelcomeEmail(client, null, settings);
    const reminder = renderReminderEmail(client, settings);
    const locked = renderLockedEmail(client, settings);
    expect(welcome).not.toContain("admin@lghowsonltd");
    expect(reminder).not.toContain("admin@lghowsonltd");
    expect(locked).not.toContain("admin@lghowsonltd");
  });
});
