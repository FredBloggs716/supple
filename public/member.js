import { api, logout } from "./auth.js";
import { icon } from "./icons.js";
import { TODAY, dayKey, mondayOf, offsetDay } from "./data.js";
import { setTheme, themeControl } from "./theme.js";
import { weeklyTests, testByKind, formatResult } from "./tests.js";
export function startMemberApp(session) {
  let data = session.workspace,
    route = "today",
    board = "Attendance",
    resultKind = "Deadlift",
    modalFocus = null,
    rows = [],
    chatMessages = [];
  // Normalize old single-programme string to array
  for (const c of data.clients) {
    if (!Array.isArray(c.programmes)) { c.programmes = c.programme ? [c.programme] : []; delete c.programme; }
  }
  const $ = (s) => document.querySelector(s);
  const esc = (v) =>
    String(v ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  const member = () => data.clients[0];
  const assignedIds = () => (member().programmes || []);
  const plan = (pid = null) => {
    if (pid) return data.programmes.find((p) => p.id === pid) || null;
    const ids = assignedIds();
    return ids.length ? (data.programmes.find((p) => p.id === ids[0]) || null) : null;
  };
  const count = () =>
    data.logs.filter((l) => l.date >= mondayOf(TODAY) && l.date <= TODAY)
      .length;
  const nav = [
    ["today", "home", "Today"],
    ["programme", "book", "My programme"],
    ["stcprogrammes", "book", "STC programmes"],
    ["chat", "message", "Victor"],
    ["nutrition", "nutrition", "Nutrition"],
    ["progress", "chart", "Progress"],
    ["library", "video", "Exercise library"],
    ["club", "trophy", "The club"],
    ["account", "user", "My account"],
  ];
  const PROG_CATS = {
    "S&C":         ["p0","p1","p3","p4","p5","ap-triphasic","ap-power","ap-platform","ap-tendon"],
    Kettlebell:    ["ap-kb","ap-found"],
    Gymnastics:    ["ap-hs1","ap-hs2","ap-hs3","ap-gym1","ap-gym2","ap-gym3","ap-gym4","ap-gym5"],
    Calisthenics:  ["ap-exstr","ap-excon"],
    Mobility:      ["p2","ap-mobility","ap-superjoints"],
    "Touch Rugby": [],
    Rugby:         [],
  };
  const avatar = () =>
    `<span class="avatar ${esc(member().colour)}">${esc(
      member()
        .name.split(" ")
        .map((n) => n[0])
        .slice(0, 2)
        .join(""),
    )}</span>`;
  const btn = (label, action, ic = "", cls = "", extra = "") =>
    `<button type="button" class="btn ${cls}" data-member-action="${action}" ${extra}>${ic ? icon(ic) : ""}${esc(label)}</button>`;
  const title = (name, sub, action = "") =>
    `<div class="page-heading"><div><h1>${esc(name)}</h1><p>${esc(sub)}</p></div><div class="heading-actions">${action}</div></div>`;
  const empty = (name, sub, ic = "book") =>
    `<section class="panel"><div class="empty-state">${icon(ic)}<h3>${esc(name)}</h3><p>${esc(sub)}</p></div></section>`;
  const dateLabel = (d) =>
    new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "short",
      timeZone: "Europe/London",
    }).format(new Date(d + "T12:00:00"));
  // Proportional club points: a partial session earns its completed share of 50.
  const xpFor = (l) =>
    Math.round(50 * (l.exerciseCount ? (l.completedCount ?? l.exerciseCount) / l.exerciseCount : 1));
  const xpWeek = () =>
    data.logs
      .filter((l) => l.date >= mondayOf(TODAY) && l.date <= TODAY)
      .reduce((s, l) => s + xpFor(l), 0);
  const sessionToday = (pid = null) => {
    const p = plan(pid);
    return p ? data.logs.find((l) => l.date === TODAY && l.programme === p.id) : null;
  };
  const startLabel = (full, pid = null) => {
    const p = plan(pid);
    const s = p ? activeSlot(p) : null;
    const l = s ? s.log : sessionToday(pid);
    if (!l) {
      if (s && s.state === "missed") return "Catch up this week's session";
      return full ? "Start your session" : "Start session";
    }
    return (l.completedCount ?? 1) >= (l.exerciseCount ?? 1) ? "Session done — review" : "Continue today's session";
  };
  const lastSession = (pid) => {
    return data.logs
      .filter((l) => l.programme === pid && l.date < TODAY && Array.isArray(l.entries) && l.entries.length)
      .sort((a, b) => b.date.localeCompare(a.date))[0] || null;
  };
  const programmeSessions = (pid) => data.logs.filter((l) => l.programme === pid).length;
  // ---- Weekly timeline ------------------------------------------------------
  // Sessions live on a calendar, not a counter: training days derive from the
  // programme's sessions/week (3 -> Mon/Wed/Fri), so the schedule manages
  // itself with no coach admin. Day indices are Monday-first (0=Mon … 6=Sun).
  const TRAINING_DAYS = { 1: [0], 2: [0, 3], 3: [0, 2, 4], 4: [0, 1, 3, 4], 5: [0, 1, 2, 3, 4], 6: [0, 1, 2, 3, 4, 5], 7: [0, 1, 2, 3, 4, 5, 6] };
  const trainingDays = (p) => TRAINING_DAYS[Math.min(7, Math.max(1, Math.round(p?.frequency || 3)))];
  // The programme calendar starts the Monday of the week of the first log, so
  // week numbers advance with real time rather than with how often you logged.
  const programmeAnchor = (p) => {
    const first = data.logs
      .filter((l) => l.programme === p.id)
      .reduce((a, l) => (!a || l.date < a ? l.date : a), null);
    return mondayOf(first || TODAY);
  };
  const rawWeek = (p) => {
    if (!p) return 1;
    const elapsed = Math.round(
      (new Date(mondayOf(TODAY) + "T12:00:00") - new Date(programmeAnchor(p) + "T12:00:00")) / 86400000,
    );
    return Math.max(1, Math.floor(elapsed / 7) + 1);
  };
  // A block that has run its course repeats (block 2, 3 …) rather than
  // sticking on its final deload week for ever.
  const weekNum = (p) => (p ? ((rawWeek(p) - 1) % Math.max(1, p.weeks)) + 1 : 1);
  const blockNum = (p) => (p ? Math.floor((rawWeek(p) - 1) / Math.max(1, p.weeks)) + 1 : 1);
  // Week-aware prescriptions: a plan has phases, and a value may be a list
  // with one entry per phase.
  const phaseIndex = (p) => {
    if (!p || !Array.isArray(p.phases) || !p.phases.length) return 0;
    const wk = weekNum(p);
    const i = p.phases.findIndex((ph) => wk >= ph.weeks[0] && wk <= ph.weeks[1]);
    return i < 0 ? p.phases.length - 1 : i;
  };
  const phaseOf = (p) => (p && Array.isArray(p.phases) && p.phases.length ? p.phases[phaseIndex(p)] : null);
  // Plans arrive resolved for every week of the block: a list holds one value per week.
  const pick = (v, p) => (Array.isArray(v) ? v[Math.min(weekNum(p) - 1, v.length - 1)] : v);
  const weekLabel = (p) => `${blockNum(p) > 1 ? "Block " + blockNum(p) + " · " : ""}Week ${weekNum(p)} of ${p.weeks}`;
  function phaseBanner(p) {
    const ph = phaseOf(p);
    if (!ph) return "";
    return `<div class="phase-banner"><span class="eyebrow">${esc(weekLabel(p).toUpperCase())} · ${esc(ph.name.toUpperCase())}</span><strong>${esc(ph.cue)}</strong><small>${esc(ph.effort)}</small></div>`;
  }
  function phaseTimeline(p) {
    if (!p || !Array.isArray(p.phases) || !p.phases.length) return "";
    const now = phaseIndex(p);
    return `<ol class="phase-track">${p.phases
      .map(
        (ph, i) =>
          `<li class="${i === now ? "now" : i < now ? "past" : ""}"><small>${ph.weeks[0] === ph.weeks[1] ? "Week " + ph.weeks[0] : "Weeks " + ph.weeks[0] + "–" + ph.weeks[1]}</small><strong>${esc(ph.name)}</strong><span>${esc(ph.cue)}</span></li>`,
      )
      .join("")}</ol>`;
  }
  // ---- sessions as groups ------------------------------------------------------
  // Every session is shown as groups run for a number of rounds. Grouped plans
  // arrive that way; older flat lists become one movement per group, with the
  // rounds read from the "3×8" at the front of the prescription.
  function sessionGroups(p, sess) {
    const known = (id) => data.exercises.find((e) => e.id === id);
    if (sess && Array.isArray(sess.groups)) {
      return sess.groups
        .map((g) => {
          const items = g.items
            .map((it) => {
              const id = pick(it.ids ?? it.id, p);
              return { id, role: it.role, rx: pick(it.rx, p), ex: known(id) };
            })
            .filter((it) => it.ex);
          return {
            // A main movement paired with its active rest is titled by the movement.
            name: /^Pairing/.test(g.name) && items[0] ? items[0].ex.name : g.name,
            rounds: pick(g.rounds, p),
            rest: g.rest,
            items,
          };
        })
        .filter((g) => g.items.length);
    }
    const list = sess ? sess.exercises : p ? p.exercises : [];
    return (list || [])
      .map((item) => {
        const m = String(item.sets || "").match(/^\s*(\d+)(?:\s*[–-]\s*(\d+))?\s*[×x]\s*(.*)$/);
        return {
          name: "",
          rounds: m ? Math.min(8, Number(m[2] || m[1])) : 1,
          rest: "",
          flat: true,
          items: [{ id: item.id, role: "", rx: item.sets, target: m ? m[3] : item.sets, ex: known(item.id) }].filter((it) => it.ex),
        };
      })
      .filter((g) => g.items.length);
  }
  // What one set of a movement is measured in, and a sensible starting number,
  // read from the first part of its prescription ("8 reps · 3 s down").
  function setSpec(item) {
    const first = String(item.target ?? item.rx ?? "").split("·")[0].toLowerCase();
    const n = Number((first.match(/\d+(?:\.\d+)?/) || [])[0]) || 0;
    if (/\bmin\b/.test(first)) return { unit: "min", label: "min", target: n || 5 };
    if (/\d\s*(?:s|sec|secs|seconds)\b|\bhold\b/.test(first)) return { unit: "sec", label: "sec", target: n || 20 };
    if (/\d\s*m\b/.test(first)) return { unit: "m", label: "m", target: n || 20 };
    return { unit: "reps", label: "reps", target: n || 8 };
  }
  const sessionMovementIds = (p, sess) => [...new Set(sessionGroups(p, sess).flatMap((g) => g.items.map((it) => it.id)))];
  // Which session definition the k-th training day of the current week shows:
  // the rotation advances straight through the programme's weeks.
  const sessionForSlot = (p, k) => {
    if (!p || !Array.isArray(p.sessions) || !p.sessions.length) return null;
    const freq = trainingDays(p).length;
    return p.sessions[((weekNum(p) - 1) * freq + k) % p.sessions.length];
  };
  // The log covering slot k of the current week: new logs carry their slot;
  // legacy logs (no session field) match by exact date instead.
  const slotLog = (p, k, date) =>
    data.logs.find(
      (l) =>
        l.programme === p.id &&
        ((l.session === k && l.date >= mondayOf(TODAY) && l.date <= TODAY) ||
          (l.session === undefined && l.date === date)),
    ) || null;
  // This week's plan: one entry per training day with its timeline state.
  const weekPlan = (p) => {
    if (!p || !Array.isArray(p.sessions) || !p.sessions.length) return [];
    return trainingDays(p).map((wd, k) => {
      const date = offsetDay(mondayOf(TODAY), wd);
      const log = slotLog(p, k, date);
      const done = log && (log.completedCount ?? 1) >= (log.exerciseCount ?? 1);
      const joined = member()?.joined || "";
      const state = done
        ? "done"
        : log
          ? "started"
          : date === TODAY
            ? "today"
            : date < TODAY
              ? date < joined
                ? "before"
                : "missed"
              : "future";
      return { k, date, sess: sessionForSlot(p, k), log, state };
    });
  };
  // What to train now: today's slot (or the one started today), else the
  // earliest missed slot to catch up, else the next upcoming session.
  const activeSlot = (p) => {
    const plan7 = weekPlan(p);
    if (!plan7.length) return null;
    return (
      plan7.find((s) => s.date === TODAY && s.state !== "done") ||
      plan7.find((s) => s.state === "missed") ||
      plan7.find((s) => s.state === "future") ||
      plan7.find((s) => s.date === TODAY) ||
      plan7.filter((s) => s.state !== "before").pop() ||
      plan7[plan7.length - 1]
    );
  };
  const currentSession = (p) => activeSlot(p)?.sess || null;
  const results = () =>
    data.measures
      .filter((m) => m.kind === resultKind)
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-8);
  const latest = (kind) =>
    data.measures
      .filter((m) => m.kind === kind)
      .sort((a, b) => a.date.localeCompare(b.date))
      .at(-1)?.value;
  let toastTimer;
  function toast(message) {
    clearTimeout(toastTimer);
    $("#toast").innerHTML = icon("checkCircle") + esc(message);
    $("#toast").classList.add("show");
    toastTimer = setTimeout(() => $("#toast").classList.remove("show"), 4200);
  }
  function normalizeMember(d) {
    for (const c of d.clients) {
      if (!Array.isArray(c.programmes)) { c.programmes = c.programme ? [c.programme] : []; delete c.programme; }
    }
  }
  // ---- offline logging ------------------------------------------------------
  // With no signal, a log is kept on this phone and sent when the connection
  // returns. Each action already carries a unique key the server de-duplicates
  // on, so a retry can never double-log.
  const QUEUEABLE = ["workout", "meal", "water", "result", "checkin"];
  const QUEUE_KEY = "stc-queue-" + session.user.id;
  const readQueue = () => {
    try {
      const q = JSON.parse(localStorage.getItem(QUEUE_KEY) || "[]");
      return Array.isArray(q) ? q : [];
    } catch {
      return [];
    }
  };
  const writeQueue = (q) => {
    try {
      if (q.length) localStorage.setItem(QUEUE_KEY, JSON.stringify(q));
      else localStorage.removeItem(QUEUE_KEY);
      return true;
    } catch {
      return false;
    }
  };
  // api() throws a plain network TypeError (no HTTP status) when there is no
  // connection; anything with a status reached the server.
  // A request that hangs on a weak signal is cut off and treated the same way;
  // if it did reach the server, the retry is recognised by its key.
  const offlineError = (error) =>
    !error?.status &&
    (error instanceof TypeError || ["TimeoutError", "AbortError"].includes(error?.name));
  const patience = (ms) => (AbortSignal.timeout ? { signal: AbortSignal.timeout(ms) } : {});
  // navigator.onLine only knows about the device's link (Wi-Fi with no internet
  // still reads as online), so also remember whether the last send got through.
  let noSignal = !navigator.onLine;
  let flushing = false;
  function syncPill() {
    const waiting = readQueue().length;
    let pill = $("#offline-pill");
    if (!noSignal && !waiting) return pill?.remove();
    if (!pill) {
      pill = document.createElement("div");
      pill.id = "offline-pill";
      pill.className = "offline-pill";
      pill.setAttribute("role", "status");
      document.body.append(pill);
    }
    const logs = waiting === 1 ? "1 log" : waiting + " logs";
    pill.textContent = flushing
      ? `Sending ${logs} saved on this phone…`
      : waiting
        ? `No signal · ${logs} saved on this phone`
        : "No signal · logs will save on this phone";
  }
  async function flushQueue() {
    if (flushing || !readQueue().length) return syncPill();
    flushing = true;
    syncPill();
    let sent = 0,
      refused = 0;
    try {
      for (let item; (item = readQueue()[0]); ) {
        try {
          const res = await api("/api/member/actions", { method: "POST", body: item, ...patience(20000) });
          data = res.workspace;
          normalizeMember(data);
          noSignal = false;
          sent++;
        } catch (error) {
          if (offlineError(error)) noSignal = true;
          // Still offline, signed out, rate-limited, busy or a server fault:
          // keep everything and try again later.
          if (!error.status || [401, 409, 429].includes(error.status) || error.status >= 500) break;
          // The server understood and said no (e.g. membership paused): this
          // one can never succeed, so drop it and say so.
          refused++;
        }
        writeQueue(readQueue().slice(1));
      }
    } finally {
      flushing = false;
      syncPill();
    }
    if (sent && !$(".modal") && !document.activeElement?.matches("input,textarea,select")) render();
    if (refused) {
      toast(`${refused === 1 ? "A saved log" : refused + " saved logs"} could not be added. Check your recent sessions.`);
    } else if (sent) {
      toast(sent === 1 ? "Your saved log has been sent." : `Your ${sent} saved logs have been sent.`);
    }
  }
  async function update(action, fields = {}) {
    const body = { action, key: crypto.randomUUID(), ...fields };
    let res;
    try {
      res = await api("/api/member/actions", {
        method: "POST",
        body,
        ...(QUEUEABLE.includes(action) ? patience(15000) : {}),
      });
    } catch (error) {
      if (!offlineError(error) || !QUEUEABLE.includes(action)) throw error;
      if (!writeQueue([...readQueue(), body])) throw error;
      noSignal = true;
      if (action === "workout") clearDraft(); // it is in the send queue now
      close();
      syncPill();
      toast("No signal. Saved on this phone and it will send when you're back online.");
      // Stops the caller's own "saved" message; the handlers ignore this.
      throw Object.assign(new Error("Saved offline."), { queued: true });
    }
    noSignal = false;
    data = res.workspace;
    normalizeMember(data);
    render();
    syncPill();
  }
  window.addEventListener("online", () => {
    noSignal = false;
    flushQueue();
  });
  window.addEventListener("offline", () => {
    noSignal = true;
    syncPill();
  });
  // ---- keep the screen awake while a session is being logged -----------------
  let wakeLock = null;
  async function syncWakeLock() {
    const wanted = !!$("#member-workout") && document.visibilityState === "visible";
    try {
      if (wanted && !wakeLock && "wakeLock" in navigator) {
        wakeLock = await navigator.wakeLock.request("screen");
        wakeLock.addEventListener("release", () => {
          wakeLock = null;
        });
      } else if (!wanted && wakeLock) {
        await wakeLock.release();
      }
    } catch {
      /* low battery or unsupported: the session still logs fine */
    }
  }
  document.addEventListener("visibilitychange", () => {
    syncWakeLock();
    if (document.visibilityState === "visible") flushQueue();
  });
  function metric(label, value, unit = "") {
    return `<div class="metric"><small>${esc(label)}</small><strong>${esc(value)} <small>${esc(unit)}</small></strong></div>`;
  }
  // Small video thumbnail that opens the technique guide for a movement.
  const thumb = (e) => {
    const m = String(e.videoUrl || "").match(/(?:youtu\.be\/|v=|embed\/|shorts\/)([A-Za-z0-9_-]{11})/);
    return m
      ? `<button type="button" class="workout-thumb-btn" data-member-action="exercise" data-id="${e.id}" aria-label="Watch ${esc(e.name)} demonstration"><img src="https://i.ytimg.com/vi/${m[1]}/mqdefault.jpg" alt="" loading="lazy">${icon("play")}</button>`
      : "";
  };
  // ---- rewards ----------------------------------------------------------------
  // A result beats a personal best when its heaviest set is heavier than any
  // logged before, or (for unloaded work) the best reps / seconds / metres is
  // higher. Only movements with history count, so a first session is not a
  // wall of "bests".
  function personalBests(entries) {
    const out = [];
    for (const en of entries) {
      const history = data.logs.filter((l) => l.date < TODAY).flatMap((l) => (l.entries || []).filter((x) => x.exercise === en.exercise));
      if (!history.length) continue;
      const setsOf = (x) => (Array.isArray(x.sets) && x.sets.length ? x.sets : [{ w: x.weight || 0, v: x.reps || 0 }]);
      const before = history.flatMap(setsOf);
      const now = setsOf(en);
      const name = data.exercises.find((e) => e.id === en.exercise)?.name || "";
      const topW = Math.max(...now.map((x) => x.w));
      const oldW = Math.max(...before.map((x) => x.w));
      const unit = en.unit && en.unit !== "reps" ? " " + en.unit : " reps";
      if (topW > 0 && topW > oldW) out.push(`${name}: ${topW} kg${oldW ? " (was " + oldW + " kg)" : ""}`);
      else if (topW === oldW) {
        const best = (list) => Math.max(...list.filter((x) => x.w === topW).map((x) => x.v));
        if (best(now) > best(before)) out.push(`${name}: ${topW ? topW + " kg × " : ""}${best(now)}${unit} (was ${best(before)})`);
      }
    }
    return out.slice(0, 4);
  }
  function celebrate(done, of, bests) {
    const full = done >= of;
    const xp = Math.round(50 * Math.min(1, done / of));
    modal(
      full ? "Session complete." : "Progress saved.",
      full ? "Every movement done. That is how the plan works." : `${done} of ${of} movements. Come back any time today to add the rest.`,
      `<div class="celebrate${full ? " full" : ""}">${full ? '<div class="confetti" aria-hidden="true">' + "<i></i>".repeat(14) + "</div>" : ""}${ring(done, of, "movements", 132)}<p class="celebrate-xp">+${xp} club points</p>${bests.length ? `<div class="best-list"><span class="eyebrow">PERSONAL BEST${bests.length > 1 ? "S" : ""}</span>${bests.map((b) => `<p>${icon("trophy")}${esc(b)}</p>`).join("")}</div>` : ""}</div><div class="modal-footer">${btn("Done", "close", "check", "primary")}</div>`,
    );
    if (full) navigator.vibrate?.([12, 60, 18]);
  }
  // ---- session draft ----------------------------------------------------------
  // Everything typed or ticked in the session form is kept on this device until
  // it is saved, so closing the form by accident (a stray tap, the back button,
  // a refresh) never loses a half-entered session.
  const DRAFT_KEY = "stc-draft-" + session.user.id;
  const draftId = (form) => `${TODAY}|${form.dataset.programme}|${form.dataset.slot ?? ""}`;
  function saveDraft() {
    const form = $("#member-workout");
    if (!form) return;
    const fields = {};
    const checked = [];
    for (const el of form.querySelectorAll("input[name],select[name],textarea[name]")) {
      if (el.type === "checkbox" || el.type === "radio") {
        if (el.checked) checked.push(el.name + "=" + el.value);
      } else fields[el.name] = el.value;
    }
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({ id: draftId(form), fields, checked }));
    } catch {}
  }
  function clearDraft() {
    try {
      localStorage.removeItem(DRAFT_KEY);
    } catch {}
  }
  function restoreDraft() {
    const form = $("#member-workout");
    if (!form) return;
    let draft;
    try {
      draft = JSON.parse(localStorage.getItem(DRAFT_KEY) || "null");
    } catch {}
    if (draft && draft.id === draftId(form)) {
      for (const [name, value] of Object.entries(draft.fields || {})) {
        const el = form.querySelector(`[name="${CSS.escape(name)}"]`);
        if (el && el.type !== "checkbox" && el.type !== "radio") el.value = value;
      }
      const want = new Set(draft.checked || []);
      for (const el of form.querySelectorAll("input[type=checkbox][name],input[type=radio][name]")) {
        if (want.has(el.name + "=" + el.value)) el.checked = true;
      }
    }
    syncSessionForm();
  }
  // Reflect ticks in the form: finished movements, the progress count and the
  // readiness advice.
  const FEEL_ADVICE = {
    1: "Good. Train as written.",
    2: "Train as written.",
    3: "Keep the loads, but drop one round from every group.",
    4: "Do the warm-up and the mobility work only. Skip anything that hurts and send your coach a check-in.",
  };
  function syncSessionForm() {
    const form = $("#member-workout");
    if (!form) return;
    let done = 0;
    const rows = [...form.querySelectorAll(".workout-row")];
    const seen = new Map();
    for (const row of rows) {
      const any = !!row.querySelector(".set-tick:checked");
      row.classList.toggle("is-done", any);
      seen.set(row.dataset.ex, seen.get(row.dataset.ex) || any);
    }
    for (const v of seen.values()) if (v) done++;
    const out = form.querySelector(".session-progress");
    if (out) out.textContent = `${done} of ${seen.size} movements`;
    const feel = form.querySelector("input[name=feel]:checked")?.value;
    const advice = form.querySelector(".feel-advice");
    if (advice) advice.textContent = feel ? FEEL_ADVICE[feel] : "";
  }
  const fmtSet = (s, unit) => `${s.w ? s.w + " kg × " : ""}${s.v}${unit === "reps" ? "" : " " + unit}`;
  // One movement in the session form: its prescription, the technique link and
  // a row per set. Sets already saved today come back filled in and ticked, so
  // a result can always be corrected.
  // Rounds may be a number (3 → "3 rounds") or coach-written text
  // ("2–3 rounds", "match"), which is shown as written.
  const roundsLabel = (r) => (typeof r === "number" ? `${r} round${r === 1 ? "" : "s"}` : esc(String(r ?? "")));
  function movementRow(item, rounds, key, prior, last) {
    const e = item.ex;
    const spec = setSpec(item);
    const unit = prior?.unit || spec.unit;
    const priorSets = prior ? (Array.isArray(prior.sets) && prior.sets.length ? prior.sets : [{ w: prior.weight, v: prior.reps }]) : [];
    const lastSets = last ? (Array.isArray(last.sets) && last.sets.length ? last.sets : [{ w: last.weight, v: last.reps }]) : [];
    // Coach-written rounds may be text ("2–3 rounds", "match"); read the first
    // number out of it so the set rows (and their ticks) always render.
    const roundsNum = typeof rounds === "number" ? rounds : parseInt(String(rounds ?? "").match(/\d+/)?.[0], 10);
    const count = Math.max(Math.min(Number.isFinite(roundsNum) && roundsNum > 0 ? roundsNum : 1, 8), priorSets.length);
    const lastHint = lastSets.length
      ? `<small class="last-hint">Last time: ${lastSets.map((x) => esc(fmtSet(x, last.unit || "reps"))).join(" · ")}</small>`
      : "";
    const sets = Array.from({ length: count }, (_, n) => {
      const saved = priorSets[n];
      const before = lastSets[Math.min(n, lastSets.length - 1)];
      const w = saved ? saved.w || "" : before?.w || "";
      const v = saved ? saved.v : spec.target;
      return `<div class="set-row"><span class="set-n">${count > 1 ? "Set " + (n + 1) : "Result"}</span><label><input name="w|${key}|${n}" type="number" inputmode="decimal" min="0" max="1000" step="0.5" value="${w}" placeholder="–" aria-label="${esc(e.name)} set ${n + 1} load in kg"><i>kg</i></label><label><input name="v|${key}|${n}" type="number" inputmode="numeric" min="1" max="100000" value="${v}" aria-label="${esc(e.name)} set ${n + 1} ${spec.label}"><i>${spec.label}</i></label><label class="set-check"><input class="set-tick" type="checkbox" name="d|${key}|${n}" value="1"${saved ? " checked" : ""} aria-label="${esc(e.name)} set ${n + 1} done"><span></span></label></div>`;
    }).join("");
    return `<div class="workout-row${priorSets.length ? " is-done" : ""}" data-ex="${esc(e.id)}" data-key="${key}" data-unit="${unit}">${thumb(e)}<div class="workout-main"><div class="workout-title">${item.role ? `<span class="role-tag">${esc(item.role)}</span>` : ""}<strong>${esc(e.name)}</strong></div><small>${esc(item.rx)}${item.rx.includes(e.equipment) ? "" : " · " + esc(e.equipment)}</small><button type="button" class="text-link" style="font-size:10px;margin-top:6px" data-member-action="exercise" data-id="${e.id}">Technique guide${icon("play")}</button></div><div class="set-list">${lastHint}${sets}</div></div>`;
  }
  const checklist = (label, lines, open) =>
    lines && lines.length
      ? `<details class="session-block"${open ? " open" : ""}><summary>${esc(label)}<small>${lines.length} steps</small></summary><ol>${lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ol></details>`
      : "";
  // The whole session form body: readiness, warm-up, groups, finisher,
  // cooldown, effort and notes.
  function sessionForm(p, sess, slot) {
    const todayLog = slot ? slot.log : p ? data.logs.find((l) => l.date === TODAY && l.programme === p.id) : null;
    const prior = new Map((todayLog?.entries || []).map((en) => [en.exercise, en]));
    const prev = lastSession(p?.id);
    const before = new Map((prev?.entries || []).map((en) => [en.exercise, en]));
    let key = 0;
    const groups = sessionGroups(p, sess)
      .map((g, gi) => {
        const head = g.flat
          ? ""
          : `<header><span class="eyebrow">GROUP ${gi + 1}</span><strong>${esc(g.name)}</strong><small>${roundsLabel(g.rounds)}${g.rest ? " · " + esc(g.rest) : ""}${g.items.length > 1 ? " · work down the list, then repeat" : ""}</small></header>`;
        return `<section class="group-card${g.flat ? " flat" : ""}">${head}${g.items.map((it) => movementRow(it, g.rounds, key++, prior.get(it.id), before.get(it.id))).join("")}</section>`;
      })
      .join("");
    const finisher = sess?.finisher ? pick(sess.finisher, p) : "";
    const feel = todayLog?.feel;
    return `${phaseBanner(p)}<fieldset class="feel"><legend>How do you feel today?</legend><div class="feel-options">${[
      [1, "Fresh"],
      [2, "Normal"],
      [3, "Tired"],
      [4, "Sore or in pain"],
    ]
      .map(([v, l]) => `<label><input type="radio" name="feel" value="${v}"${feel === v ? " checked" : ""}><span>${l}</span></label>`)
      .join("")}</div><p class="feel-advice" role="status"></p></fieldset>${checklist("Warm-up", sess?.warmup, !todayLog)}${groups}${
      finisher && !/^no finisher/i.test(finisher) ? `<div class="finisher"><span class="eyebrow">FINISHER</span><p>${esc(finisher)}</p></div>` : ""
    }${checklist("Cooldown", sess?.cooldown, false)}<div class="session-wrap-up"><label class="field"><span>How hard was that? (optional)</span><select name="rpe"><option value="">Choose…</option>${[
      [4, "4 · easy"],
      [5, "5 · comfortable"],
      [6, "6 · working"],
      [7, "7 · hard, 3 reps left"],
      [8, "8 · very hard, 2 reps left"],
      [9, "9 · near limit"],
      [10, "10 · nothing left"],
    ]
      .map(([v, l]) => `<option value="${v}"${todayLog?.rpe === v ? " selected" : ""}>${l}</option>`)
      .join("")}</select></label><label class="field"><span>Note for your coach (optional)</span><textarea name="note" maxlength="300" rows="2" placeholder="What went well, what hurt, what to change">${esc(todayLog?.note || "")}</textarea></label></div>`;
  }
  // Read-only preview of the session that is up next, grouped the way it is trained.
  function programmeRows(progArg = null) {
    const p = progArg || plan();
    const sess = currentSession(p);
    return sessionGroups(p, sess)
      .map((g, gi) => {
        const head = g.flat
          ? ""
          : `<header><span class="eyebrow">GROUP ${gi + 1}</span><strong>${esc(g.name)}</strong><small>${roundsLabel(g.rounds)}${g.rest ? " · " + esc(g.rest) : ""}</small></header>`;
        return `<section class="group-card preview${g.flat ? " flat" : ""}">${head}${g.items
          .map(
            (it) =>
              `<div class="workout-row">${thumb(it.ex)}<div class="workout-main"><div class="workout-title">${it.role ? `<span class="role-tag">${esc(it.role)}</span>` : ""}<strong>${esc(it.ex.name)}</strong></div><small>${esc(it.rx)}</small><button type="button" class="text-link" style="font-size:10px;margin-top:6px" data-member-action="exercise" data-id="${it.ex.id}">Technique guide${icon("play")}</button></div></div>`,
          )
          .join("")}</section>`;
      })
      .join("");
  }
  // The week at a glance: Mon/Wed/Fri chips with done / today / catch-up /
  // upcoming states. Tap an open day to log that session; missed days stay
  // loggable all week; upcoming days unlock on the day.
  function weekStripPanel(p) {
    const plan7 = p ? weekPlan(p) : [];
    if (!plan7.length) return "";
    const shortName = (s) => esc(String(s?.name || "Session").split("—")[0].trim());
    const dayShort = (d) =>
      new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "Europe/London" }).format(new Date(d + "T12:00:00"));
    const stateLabel = { done: "Done", started: "In progress", today: "Today", missed: "Catch up", future: "Upcoming", before: "Before you joined" };
    const chip = (s) => {
      const open = s.state !== "future" && s.state !== "before";
      const tag = open ? "button" : "div";
      const act = open ? ` type="button" data-member-action="start-workout" data-programme="${esc(p.id)}" data-slot="${s.k}"` : "";
      return `<${tag} class="week-chip ${s.state}"${act}><small>${dayShort(s.date)} ${dateLabel(s.date)}</small><strong>${shortName(s.sess)}</strong><span>${s.state === "done" ? icon("checkCircle") : ""}${stateLabel[s.state]}</span></${tag}>`;
    };
    return `<section class="panel week-strip-panel" style="margin-top:22px"><div class="panel-head"><h2>This week's sessions</h2><span class="week-strip-count">${esc(weekLabel(p).toUpperCase())}</span></div><div class="week-strip">${plan7.map(chip).join("")}</div><div class="panel-footer"><span>Missed a day? It stays open to catch up all week — a fresh week starts Monday.</span></div></section>`;
  }
  // Shown once a block has run its full length: what comes next, and the
  // reminder that the coach decides when to move up.
  function blockCompleteCard(p) {
    if (!p || blockNum(p) < 2) return "";
    return `<section class="panel panel-pad block-complete"><span class="eyebrow">BLOCK COMPLETE</span><h2>You finished ${esc(p.name)}.</h2><p>${p.next ? "Next step: " + esc(p.next) + ". " : ""}Your coach decides when you move up. Until then this block repeats — start each movement a little heavier than last time.</p>${btn("Ask to move up", "checkin", "message", "small")}</section>`;
  }
  // Ring showing this week's sessions against the plan.
  function ring(done, of, label, size = 104) {
    const r = size / 2 - 8;
    const c = 2 * Math.PI * r;
    const pct = of ? Math.min(1, done / of) : 0;
    return `<div class="ring" style="width:${size}px;height:${size}px"><svg viewBox="0 0 ${size} ${size}" aria-hidden="true"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" class="ring-track"/><circle cx="${size / 2}" cy="${size / 2}" r="${r}" class="ring-fill" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - pct)}" style="--ring-from:${c}"/></svg><div class="ring-label"><strong>${done}<small>/${of}</small></strong><span>${esc(label)}</span></div></div>`;
  }
  function weekRing(p) {
    if (!p) return "";
    const plan7 = weekPlan(p);
    const of = plan7.length || trainingDays(p).length;
    const done = plan7.length ? plan7.filter((s) => s.state === "done" || s.state === "started").length : count();
    return ring(Math.min(done, of), of, "this week");
  }
  function todayPage() {
    const next = data.sessions
      .filter((s) => s.date >= TODAY && s.status !== "Completed")
      .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))[0];
    const p0 = plan();
    const wk = p0 ? weekNum(p0) : null;
    const prevS = p0 ? lastSession(p0.id) : null;
    const active = p0 ? activeSlot(p0) : null;
    const nextLabel = active?.sess
      ? ` · ${active.state === "missed" ? "Catch up" : active.date === TODAY ? "Today" : dateLabel(active.date)}: ${active.sess.name}`
      : "";
    const heroSub = p0
      ? `${weekLabel(p0)}${phaseOf(p0) ? " · " + phaseOf(p0).name + " phase" : ""} · ${programmeSessions(p0.id) === 1 ? "1 session" : programmeSessions(p0.id) + " sessions"} logged${prevS ? " · Last: " + dateLabel(prevS.date) : ""}${nextLabel}`
      : "Your coach will assign your programme here. For now, make yourself at home.";
    const first = member().name.split(" ")[0];
    const hour = new Date().getHours();
    const hello = hour < 12 ? "Morning" : hour < 18 ? "Afternoon" : "Evening";
    const allDone = p0 && active && active.state === "done";
    const heroEyebrow = !p0
      ? "A PLACE TO START"
      : allDone
        ? "DONE FOR TODAY"
        : active?.state === "missed"
          ? "CATCH UP"
          : active?.date === TODAY
            ? "TODAY’S SESSION"
            : active
              ? "NEXT SESSION · " + dateLabel(active.date).toUpperCase()
              : "YOUR TRAINING PLAN";
    const heroTitle = !p0 ? "Welcome to your club." : active?.sess ? active.sess.name : p0.name;
    const heroLine = p0
      ? `${p0.name} · ${weekLabel(p0)}${phaseOf(p0) ? " · " + phaseOf(p0).name + " phase" : ""}`
      : heroSub;
    return `<div class="home-greeting"><h1>${hello}, ${esc(first)}.</h1>${btn("Check in", "checkin", "message", "small")}</div><div class="hero member-hero today-hero"><div><div class="eyebrow">${esc(heroEyebrow)}</div><h2>${esc(heroTitle)}</h2><p>${esc(heroLine)}</p><div class="hero-actions">${p0 ? btn(allDone ? "Open today’s session" : startLabel(true), "start-workout", "arrow", "white", `data-programme="${p0.id}"`) : btn("Send a check-in", "checkin", "arrow", "white")}</div></div>${weekRing(p0)}</div>${p0 ? phaseBanner(p0) : ""}${blockCompleteCard(p0)}${weekStripPanel(p0)}<div class="metrics-grid section-gap">${metric("Training streak", member().streak, member().streak === 1 ? "week" : "weeks")}${metric("Club points this week", xpWeek(), "XP")}${metric("Sessions logged", data.logs.length, "")}</div><div class="${next ? "two-col" : ""} section-gap" style="margin-top:22px">${next ? "" : "<!--"}<section class="panel"><div class="panel-head"><h2>Your booked session</h2>${icon("calendar")}</div>${next ? `<div class="session-row"><span class="session-time">${esc(next.time)}</span><i class="session-bar"></i><div class="session-info"><strong>${esc(next.name)}</strong><small>${dateLabel(next.date)} · ${next.duration} min · Coach ${esc(next.coach)}</small></div></div>` : '<div class="panel-pad muted">No sessions booked yet. Your coach will add them here.</div>'}<div class="panel-footer"><span>Keep a little space in your week for yourself.</span></div></section>${next ? "" : "-->"}<section class="panel"><div class="panel-head"><h2>This week's tests</h2>${icon("target")}</div>${weeklyTests(TODAY)
      .map((t) => {
        const mine = data.measures
          .filter((m) => m.kind === t.kind && m.date >= mondayOf(TODAY) && m.date <= TODAY)
          .sort((a, b) => (a.date < b.date ? -1 : 1));
        const done = mine.length > 0;
        return `<div class="meal-row"><span class="meal-icon">${icon(done ? "checkCircle" : "target")}</span><div><strong>${esc(t.kind)}</strong><small>${done ? "Logged · " + formatResult(t.kind, mine[mine.length - 1].value) : "Not logged yet this week"}</small></div>${done ? '<span class="pill success">Done</span>' : btn("Log", "result", "plus", "small", `data-kind="${esc(t.kind)}"`)}</div>`;
      })
      .join("")}<div class="panel-footer"><span>Three club tests rotate every Monday. Log them to take your place on the board.</span></div></section></div><div class="two-col section-gap" style="margin-top:22px"><section class="panel panel-pad"><h2>A few words for your coach.</h2><p class="muted" style="font-size:12px;line-height:1.8;margin:13px 0 18px">How’s training feeling? Share what’s going well, and where a little help would go a long way.</p>${btn("Send a check-in", "checkin", "message", "small")}</section><section class="panel"><div class="panel-head"><h2>Recent training</h2>${icon("dumbbell")}</div>${
      data.logs
        .slice(-4)
        .reverse()
        .map(
          (l) =>
            `<div class="meal-row"><span class="meal-icon">${icon("checkCircle")}</span><div><strong>${esc(l.type)}</strong><small>${dateLabel(l.date)} · Session complete</small></div><span class="pill success">+${xpFor(l)} XP</span></div>`,
        )
        .join("") ||
      '<div class="panel-pad muted">Your first session will appear here.</div>'
    }</section>`;
  }
  function programmePage() {
    const ids = assignedIds();
    const assigned = ids.map((id) => data.programmes.find((p) => p.id === id)).filter(Boolean);
    const catalogue = data.programmes.filter((p) => !ids.includes(p.id));

    let html = title(
      "A plan with purpose.",
      assigned.length
        ? `${assigned.length} programme${assigned.length > 1 ? "s" : ""} assigned to you`
        : "Browse what's on offer below.",
    );

    if (assigned.length) {
      for (const p of assigned) {
        const wk = weekNum(p);
        const total = programmeSessions(p.id);
        const prev = lastSession(p.id);
        const nextS = currentSession(p);
        const progressLine = `${weekLabel(p)} · ${total} session${total !== 1 ? "s" : ""} logged${prev ? " · Last: " + dateLabel(prev.date) : ""}${nextS ? " · Next: " + nextS.name : ""}`;
        const guideHtml = p.guide
          ? `<details class="coach-guide"><summary>Coach's guide${icon("book")}</summary><p style="font-size:13px;line-height:1.9;margin-bottom:14px">${esc(p.guide.intro)}</p><ol class="technique-list">${(p.guide.tips || []).map((t) => `<li>${esc(t)}</li>`).join("")}</ol></details>`
          : "";
        html += `<section class="panel" style="margin-bottom:22px"><div class="programme-cover"><span class="eyebrow">YOUR ASSIGNED PROGRAMME</span><img class="cover-mark" src="assets/logo-mark-white.png" alt=""><h3>${esc(p.name)}</h3></div><div class="panel-pad"><p style="font-size:11px;color:var(--muted);margin-bottom:10px">${esc(progressLine)}</p><p style="font-size:13px;line-height:1.8;margin-bottom:14px">${esc(p.description)}</p>${phaseTimeline(p)}${guideHtml}${nextS ? `<div class="section-label" style="margin-top:18px">Up next · ${esc(nextS.name)}</div>` : ""}${programmeRows(p)}<div style="margin-top:20px">${btn(startLabel(false, p.id), "start-workout", "play", "accent", `data-programme="${esc(p.id)}"`)}</div></div></section>`;
      }
    } else {
      html += empty(
        "Your training starts with you.",
        "Send your coach a check-in to talk about your goals.",
      );
    }

    if (catalogue.length) {
      html += `<div class="page-heading" style="margin-top:28px"><div><div class="eyebrow">ALL CLUB PROGRAMMES</div><h2>What's on offer.</h2><p>Your coach will assign the right one for you.</p></div></div>`;
      for (const p of catalogue) {
        html += `<section class="panel" style="margin-bottom:16px"><div class="programme-cover ${esc(p.colour)}" style="padding:22px 24px 18px"><span class="eyebrow">SOCIAL TRAINING CLUB</span><img class="cover-mark" src="assets/logo-mark${p.colour === "light" ? "" : "-white"}.png" alt="" style="opacity:0.25"><h3>${esc(p.name)}</h3></div><div class="panel-pad"><div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px"><span class="pill neutral">${esc(p.goal)}</span><span class="pill neutral">${p.weeks} weeks</span><span class="pill neutral">${p.frequency} sessions/week</span></div><p style="font-size:12px;line-height:1.8">${esc(p.description)}</p></div></section>`;
      }
    }

    return html;
  }
  function stcProgrammesPage() {
    const ids = assignedIds();
    const catOrder = Object.keys(PROG_CATS);
    const bucketed = {};
    const seen = new Set();
    for (const cat of catOrder) {
      bucketed[cat] = PROG_CATS[cat]
        .map((id) => data.programmes.find((p) => p.id === id))
        .filter(Boolean);
      for (const p of bucketed[cat]) seen.add(p.id);
    }
    const overflow = data.programmes.filter((p) => !seen.has(p.id));
    if (overflow.length) {
      bucketed["Other"] = overflow;
      catOrder.push("Other");
    }
    let html = title("Everything the club offers.", "Browse all programmes by category. Your coach assigns the right one for you.");
    for (const cat of catOrder) {
      const progs = bucketed[cat] || [];
      html += `<div class="page-heading" style="margin-top:28px;margin-bottom:6px"><div><div class="eyebrow">${esc(cat.toUpperCase())}</div><h2>${esc(cat)}</h2></div></div>`;
      if (!progs.length) {
        html += `<section class="panel" style="margin-bottom:16px"><div class="panel-pad muted">Coming soon — check back after the next club update.</div></section>`;
        continue;
      }
      for (const p of progs) {
        const mine = ids.includes(p.id);
        html += `<section class="panel" style="margin-bottom:14px"><div class="programme-cover ${esc(p.colour)}" style="padding:22px 24px 18px"><span class="eyebrow">${mine ? "YOUR ASSIGNED PROGRAMME" : "SOCIAL TRAINING CLUB"}</span><img class="cover-mark" src="assets/logo-mark${p.colour === "light" ? "" : "-white"}.png" alt="" style="opacity:0.25"><h3>${esc(p.name)}</h3></div><div class="panel-pad"><div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px"><span class="pill neutral">${esc(p.goal)}</span><span class="pill neutral">${p.weeks} weeks</span><span class="pill neutral">${p.frequency} sessions/week</span>${mine ? '<span class="pill success">Your programme</span>' : ""}</div><p style="font-size:12px;line-height:1.8">${esc(p.description)}</p>${mine ? `<div style="margin-top:14px"><button class="btn small" data-member-nav="programme">${icon("arrow")}Go to my programme</button></div>` : ""}</div></section>`;
      }
    }
    return html;
  }
  function nutritionPage() {
    const meals = data.meals.filter((m) => m.date === TODAY);
    const total = meals.reduce(
      (a, m) => {
        for (const k of ["calories", "protein", "carbs", "fat"]) a[k] += m[k];
        return a;
      },
      { calories: 0, protein: 0, carbs: 0, fat: 0 },
    );
    const water = data.water[member().id + "-" + TODAY] || 0;
    return `${title("Fuel the work.", "Your daily targets, set with your coach.", btn("Log food", "meal", "plus", "accent"))}<div class="stats-grid">${[
      ["calories", "Energy", "kcal"],
      ["protein", "Protein", "g"],
      ["carbs", "Carbs", "g"],
      ["fat", "Fats", "g"],
    ]
      .map(
        ([key, label, unit]) =>
          `<div class="stat"><div class="stat-top">${label}${icon("nutrition")}</div><div class="stat-number">${Math.round(total[key] * 10) / 10}<small>${unit}</small></div><div class="stat-bottom">of ${member().targets[key]} ${unit} daily target</div><div class="progress-track" style="margin-top:13px"><i style="width:${Math.min(100, (total[key] / member().targets[key]) * 100)}%"></i></div></div>`,
      )
      .join(
        "",
      )}</div><div class="two-col"><section class="panel"><div class="panel-head"><h2>On the plate</h2><span class="pill neutral">Today</span></div>${meals.map((m) => `<div class="meal-row"><span class="meal-icon">${icon("nutrition")}</span><div><strong>${esc(m.name)}</strong><small>${esc(m.type)} · ${m.protein}g protein · ${m.carbs}g carbs · ${m.fat}g fat</small></div><span class="mono">${m.calories} kcal</span></div>`).join("") || '<div class="panel-pad muted">Log your first meal of the day.</div>'}</section><div class="stack"><section class="panel panel-pad"><h2>A little more water.</h2><p class="muted" style="margin-top:12px">${(water * 0.25).toFixed(2)} L logged · 2 L goal</p><div class="water-controls"><div class="water-glasses">${Array.from({ length: 8 }, (_, i) => icon("drop", i < water ? "filled" : "")).join("")}</div>${btn("250 ml", "water", "plus", "small")}</div></section><div class="tip">${icon("nutrition")}<div><strong>Consistency over perfection.</strong>One meal doesn’t define a week. Build habits you can keep coming back to.</div></div></div></div>`;
  }
  function progressChart() {
    const points = results();
    if (!points.length)
      return '<div class="empty-state">Log your first result to start your chart.</div>';
    const values = points.map((p) => p.value),
      max = Math.max(...values) * 1.1;
    const x = (i) => 35 + (i * 500) / Math.max(1, points.length - 1),
      y = (v) => 175 - (v / max) * 150;
    return `<div class="chart-wrap"><svg viewBox="0 0 570 205" role="img" aria-label="${esc(points.map((p) => dateLabel(p.date) + ": " + p.value).join(", "))}">${[0, 1, 2, 3].map((i) => `<line x1="35" x2="535" y1="${y((max * i) / 3)}" y2="${y((max * i) / 3)}" stroke="#e6e9f0"/><text x="25" y="${y((max * i) / 3) + 4}" text-anchor="end">${Math.round((max * i) / 3)}</text>`).join("")}<polyline points="${values.map((v, i) => x(i) + "," + y(v)).join(" ")}" fill="none" stroke="#002c8c" stroke-width="3"/>${points.map((p, i) => `<circle cx="${x(i)}" cy="${y(p.value)}" r="4" fill="#002c8c"/><text x="${x(i)}" y="200" text-anchor="middle">${dateLabel(p.date)}</text>`).join("")}</svg></div>`;
  }
  function progressPage() {
    const kinds = [...new Set([...weeklyTests(TODAY).map((t) => t.kind), "Body weight", ...data.measures.map((m) => m.kind)])];
    if (!kinds.includes(resultKind)) resultKind = kinds[0];
    return `${title("See the work add up.", "Keep a clear picture of your own progress.", btn("Log result", "result", "plus", "accent"))}<div class="metrics-grid section-gap">${metric("Latest deadlift", latest("Deadlift") ?? "—", "kg")}${metric("Latest body weight", latest("Body weight") ?? "—", "kg")}${metric("This week", count(), "sessions")}</div><section class="panel large-chart"><div class="panel-head"><h2>Your progress</h2><span class="pill neutral">Latest 8 results</span></div><div class="chart-options"><div class="tabs">${[...new Set([...weeklyTests(TODAY).map((t) => t.kind), "Body weight", ...data.measures.map((m) => m.kind)])].map((k) => `<button class="tab ${resultKind === k ? "active" : ""}" data-member-action="metric" data-value="${esc(k)}">${esc(k)}</button>`).join("")}</div></div>${progressChart()}<div class="panel-footer"><span>${resultKind === "Body weight" ? "Your body weight is private to you and your coach." : "Keep the conditions consistent between tests."}</span></div></section>`;
  }
  function exerciseCards(query = "") {
    const list = data.exercises.filter((e) =>
      (e.name + " " + e.category).toLowerCase().includes(query.toLowerCase()),
    );
    const thumb = (e) => {
      const m = String(e.videoUrl || "").match(/(?:youtu\.be\/|v=|embed\/|shorts\/)([A-Za-z0-9_-]{11})/);
      return m ? `<img class="exercise-thumb" src="https://i.ytimg.com/vi/${m[1]}/hqdefault.jpg" alt="" loading="lazy">` : "";
    };
    return (
      list
        .map(
          (e, i) =>
            `<article class="panel exercise-card"><div class="exercise-visual${thumb(e) ? " has-thumb" : ""}">${thumb(e)}<span class="eyebrow">THE MOVEMENT LIBRARY</span>${thumb(e) ? "" : icon("dumbbell")}<span class="exercise-index">STC / ${String(i + 1).padStart(3, "0")}</span><button class="play-button" data-member-action="exercise" data-id="${e.id}" aria-label="View ${esc(e.name)}">${icon(e.video || e.videoUrl ? "play" : "arrow")}</button></div><div class="programme-body"><h3>${esc(e.name)}</h3><div class="programme-meta"><span>${esc(e.equipment)}</span><span>${e.video || e.videoUrl ? "Video demonstration" : "Technique guide"}</span></div><div class="exercise-category"><span class="pill neutral">${esc(e.category)}</span>${btn("View", "exercise", "arrow", "small", `data-id="${e.id}"`)}</div></div></article>`,
        )
        .join("") ||
      '<div class="empty-state">No movements found. Try another search.</div>'
    );
  }
  function libraryPage() {
    return `${title("Move with confidence.", "Your coach’s cues and demonstrations, in one place.")}<div class="toolbar"><label class="search-field">${icon("search")}<input id="member-exercise-search" type="search" placeholder="Search exercises..." aria-label="Search exercises"></label></div><div class="cards-grid" id="member-exercises">${exerciseCards()}</div>`;
  }
  function clubPage() {
    const weekly = weeklyTests(TODAY);
    if (board !== "Attendance" && !weekly.some((t) => t.kind === board))
      board = "Attendance";
    const boardTest = weekly.find((t) => t.kind === board);
    const list = rows
      .filter((r) => board === "Attendance" || r.tests?.[board] != null)
      .sort((a, b) =>
        board === "Attendance"
          ? b.sessions - a.sessions || b.adherence - a.adherence
          : boardTest?.dir === "lower"
            ? a.tests[board] - b.tests[board]
            : b.tests[board] - a.tests[board],
      );
    return `${title("A little friendly competition.", "Your club. Your people. Celebrate showing up.", btn("Log a test result", "result", "plus", "accent"))}<div class="leader-hero"><div><div class="eyebrow">STRONGER TOGETHER</div><h2>Different starting points.<br>One team.</h2><p>Every session counts. Earn 50 XP each time you train.</p></div>${icon("trophy")}</div>${!member().leaderboardOptIn ? '<div class="tip section-gap">' + icon("shield") + "<div><strong>You control what you share.</strong>Turn on club participation in My account to share your attendance and benchmarks. Body weight and coach notes always stay private.</div></div>" : ""}<section class="panel" style="margin-bottom:22px"><div class="panel-head"><h2>Club feed</h2>${(() => { let wa = ""; try { const u = new URL(data.settings.whatsapp || ""); if (u.protocol === "https:") wa = u.href; } catch {} return wa ? `<a class="btn small" href="${esc(wa)}" target="_blank" rel="noopener">${icon("message")}Club WhatsApp</a>` : icon("users"); })()}</div>${(data.feed || []).length ? (data.feed || []).map((f) => { const mine = f.client === member().id; const liked = (f.kudos || []).includes(member().id); const what = f.kind === "test" ? `${esc(f.title)} · ${formatResult(f.title, f.value)}` : `${esc(f.title)} · ${esc(f.detail)}`; return `<div class="meal-row"><span class="meal-icon">${icon(f.kind === "test" ? "target" : "checkCircle")}</span><div><strong>${esc(f.name)}${mine ? " (you)" : ""}</strong><small>${dateLabel(f.date)} · ${what}</small></div><button class="btn small ${liked ? "primary" : ""}" data-member-action="kudos" data-id="${f.id}" aria-label="Give kudos">🔥${(f.kudos || []).length ? " " + (f.kudos || []).length : ""}</button></div>`; }).join("") : `<div class="panel-pad muted">Sessions and test results appear here as the club trains. ${member().leaderboardOptIn ? "Log a session to start the feed." : "Turn on club participation in My account to share yours."}</div>`}</section><section class="panel"><div class="panel-head"><h2>The club leaderboard</h2><span class="pill neutral">${board === "Attendance" ? "This week" : "This week's test"}</span></div><div class="chart-options" style="padding-bottom:17px"><div class="tabs">${["Attendance", ...weekly.map((t) => t.kind)].map((k) => `<button class="tab ${board === k ? "active" : ""}" data-member-action="board" data-value="${esc(k)}">${esc(k)}</button>`).join("")}</div></div><div class="table-wrap"><table><thead><tr><th>Rank</th><th>Club member</th><th>${board === "Attendance" ? "Sessions" : "Result"}</th><th>${board === "Attendance" ? "Tests + points" : "Club points"}</th></tr></thead><tbody>${list.map((r, i) => `<tr><td><span class="rank ${i === 0 ? "top" : ""}">${String(i + 1).padStart(2, "0")}</span></td><td><strong>${esc(r.name)}</strong>${r.id === member().id ? '<span class="pill neutral" style="margin-left:8px">You</span>' : ""}</td><td class="mono">${board === "Attendance" ? r.sessions : formatResult(board, r.tests[board])}</td><td>${board === "Attendance" ? `<span class="pill ${r.testsThisWeek ? "success" : "neutral"}">${r.testsThisWeek ?? 0}/3 tests</span> <span class="pill success">${r.xp ?? r.sessions * 50} XP</span>` : `<span class="pill success">${r.xp ?? r.sessions * 50} XP</span>`}</td></tr>`).join("") || '<tr><td colspan="4">No results logged this week yet. Your next result can start the board.</td></tr>'}</tbody></table></div></section>`;
  }
  function chatPage() {
    const messages = chatMessages;
    function chatBubbles() {
      if (!messages.length) return '<div class="chat-empty"><p>Ask me anything — technique, which programme suits you, how to progress, nutrition basics, or how to use the app.</p></div>';
      return messages.map(m => {
        const safeContent = esc(m.content).replace(/\n/g, "<br>");
        return `<div class="chat-msg chat-msg--${m.role}"><div class="chat-bubble">${safeContent}</div></div>`;
      }).join("");
    }
    function refreshMsgs() {
      const el = document.getElementById("chat-msgs");
      if (!el) return;
      el.innerHTML = chatBubbles();
      el.scrollTop = el.scrollHeight;
    }
    // Wire up the form after the page HTML lands in the DOM
    setTimeout(() => {
      const form = document.getElementById("chat-form");
      if (!form) return;
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const input = document.getElementById("chat-input");
        const send = document.getElementById("chat-send");
        const text = input.value.trim();
        if (!text) return;
        input.value = "";
        messages.push({ role: "user", content: text });
        const loadingMsg = { role: "assistant", content: "…" };
        messages.push(loadingMsg);
        refreshMsgs();
        if (send) send.disabled = true;
        try {
          const res = await api("/api/chat", {
            method: "POST",
            body: { messages: messages.filter(m => m !== loadingMsg).map(m => ({ role: m.role, content: m.content })) },
          });
          const idx = messages.indexOf(loadingMsg);
          if (idx !== -1) messages[idx] = { role: "assistant", content: res.reply };
        } catch {
          const idx = messages.indexOf(loadingMsg);
          if (idx !== -1) messages[idx] = { role: "assistant", content: "Victor is temporarily unavailable. Try again in a moment." };
        }
        refreshMsgs();
        if (send) send.disabled = false;
      });
    }, 0);
    return `${title("Victor", "Ask anything about your training, the programmes or how the app works.")}<div class="chat-wrap"><div class="chat-messages" id="chat-msgs">${chatBubbles()}</div><form class="chat-input-row" id="chat-form"><input class="chat-input" id="chat-input" type="text" placeholder="Ask Victor…" autocomplete="off" maxlength="500" required><button class="btn accent" type="submit" id="chat-send">Send</button></form></div>`;
  }
  // "Add to home screen": a button where the browser offers one (Android,
  // Chrome, Edge), a one-line how-to on iPhone/iPad, nothing once installed.
  function installBlock() {
    const installed =
      window.matchMedia?.("(display-mode: standalone)").matches || navigator.standalone;
    if (installed) return "";
    if (window.stcInstallPrompt) {
      return `<div class="install-block"><strong>Put the club on your home screen</strong><p>Opens like an app, and your programme loads even with no signal.</p>${btn("Install the app", "install", "download", "full")}</div>`;
    }
    if (/iphone|ipad|ipod/i.test(navigator.userAgent)) {
      return `<div class="install-block"><strong>Put the club on your home screen</strong><p>In Safari, tap Share, then “Add to Home Screen”. It opens like an app, and your programme loads even with no signal.</p></div>`;
    }
    return "";
  }
  function accountPage() {
    return `${title("Your corner of the club.", "A few details, just for you.")}<div class="two-col"><section class="panel panel-pad"><div class="profile-head">${avatar()}<div><h3>${esc(member().name)}</h3><p>${esc(member().email)}</p></div></div><div class="info-row"><span>Your coach</span><strong>${esc(data.settings.coach)}</strong></div><div class="info-row"><span>Your goal</span><strong>${esc(member().goal)}</strong></div><form id="member-privacy"><div class="settings-row"><div><strong>Join the club leaderboard</strong><p>Share your first name, last initial, attendance and training benchmarks with signed-in club members. Your body weight stays private.</p></div><label class="switch"><input name="optIn" type="checkbox" ${member().leaderboardOptIn ? "checked" : ""} aria-label="Join the club leaderboard"><span></span></label></div><button class="btn primary" type="submit">Save preference${icon("check")}</button></form></section><section class="panel panel-pad"><h2>Your sign-in details</h2><p class="muted" style="font-size:12px;line-height:1.8;margin:13px 0 22px">Your records are shared only with your coach. Sign out when you finish on a shared device.</p><div class="account-actions">${btn("Change password", "password", "shield", "full")}${btn("Sign out", "logout", "arrow", "full")}</div><div class="install-block"><strong>Appearance</strong><p>Dark is easier on the eyes in a dim gym.</p>${themeControl("data-member-action")}</div>${installBlock()}</section></div>`;
  }
  function lockScreen() {
    const bank = data.settings?.bank;
    const memberName = member()?.name ?? "";
    const bankDetails = bank
      ? `<div class="panel" style="margin:1.5rem 0">
          <p style="margin:0 0 .5rem"><strong>Pay by standing order:</strong></p>
          <p style="margin:.25rem 0">Payee: <strong>${esc(bank.name)}</strong></p>
          <p style="margin:.25rem 0">Sort code: <strong>${esc(bank.sort)}</strong></p>
          <p style="margin:.25rem 0">Account: <strong>${esc(bank.account)}</strong></p>
          <p style="margin:.25rem 0">Reference: <strong>${esc(memberName)}</strong></p>
        </div>`
      : `<p style="margin:1rem 0">See your welcome email for payment details, or contact your coach.</p>`;
    return `<div style="min-height:100vh;display:flex;align-items:center;justify-content:center;padding:2rem">
      <section class="panel" style="max-width:420px;width:100%;text-align:center">
        <h2 style="margin:0 0 .5rem">Membership payment due</h2>
        <p style="margin:0 0 1rem;color:var(--muted)">Your access has been paused because your membership payment is overdue.</p>
        ${bankDetails}
        <p style="margin:1rem 0;font-size:.9rem">Access is restored once your coach confirms your payment.</p>
        <button class="btn" data-member-action="logout" style="margin-top:.5rem">Sign out</button>
      </section>
    </div>`;
  }
  function render() {
    if (data.locked) {
      document.title = "Membership payment due · Social Training Club";
      document.body.classList.remove("show-ticker");
      $("#app").innerHTML = lockScreen();
      return;
    }
    document.title = `${nav.find((n) => n[0] === route)?.[2]} · Social Training Club`;
    // The weekly-challenge bar belongs to the club page only.
    document.body.classList.toggle("show-ticker", route === "club");
    $("#app").innerHTML =
      `<button class="menu-scrim" data-member-action="menu-close" aria-label="Close navigation"></button><aside class="sidebar"><a class="brand" href="#today" data-member-nav="today"><img src="assets/logo-mark.png" alt=""><div class="wordmark">SOCIAL<br>TRAINING CLUB<span>STRONGER TOGETHER</span></div></a><div class="workspace-switch"><span class="workspace-icon">${icon("users")}</span><span><strong>Member workspace</strong><small>${esc(data.settings.club)}</small></span></div><p class="nav-label">YOUR TRAINING</p><nav class="nav-list">${nav.map(([key, ic, name]) => `<button class="nav-link ${key === route ? "active" : ""}" data-member-nav="${key}" ${key === route ? 'aria-current="page"' : ""}>${icon(ic)}${name}</button>`).join("")}</nav><div class="sidebar-bottom"><div class="club-note">${icon("heart")}<strong>Good people. Better together.</strong>Keep showing up. We’re in your corner.</div><button class="coach-profile" data-member-nav="account">${avatar()}<span><strong>${esc(member().name)}</strong><small>Club member</small></span>${icon("chevron")}</button></div></aside><div class="shell"><header class="topbar"><button class="icon-btn mobile-menu" data-member-action="menu" aria-label="Open navigation">${icon("menu")}</button><div class="breadcrumbs"><span>Your club</span>${icon("chevron")}<strong>${nav.find((n) => n[0] === route)?.[2]}</strong></div><button class="icon-btn" data-member-nav="account" aria-label="Your account">${avatar()}</button></header><main class="content" id="main" tabindex="-1">${{ today: todayPage, programme: programmePage, stcprogrammes: stcProgrammesPage, chat: chatPage, nutrition: nutritionPage, progress: progressPage, library: libraryPage, club: clubPage, account: accountPage }[route]()}<footer class="page-footer"><span class="footer-brand"><img src="assets/logo-mark.png" alt="">Social Training Club · Built on showing up.</span><span class="local-status"><i class="dot"></i>Shared with your coach</span></footer></main></div>`;
  }
  async function go(next) {
    route = nav.some((n) => n[0] === next) ? next : "today";
    close();
    history.replaceState(null, "", "#" + route);
    if (route === "club") rows = (await api("/api/leaderboard")).rows;
    render();
    window.scrollTo(0, 0);
  }
  function modal(title, sub, body) {
    if (!$("#modal-root").children.length) modalFocus = document.activeElement;
    $("#modal-root").innerHTML =
      `<div class="modal-backdrop"><section class="modal" role="dialog" aria-modal="true" aria-labelledby="member-dialog-title"><header class="modal-head"><div><h2 id="member-dialog-title">${esc(title)}</h2><p>${esc(sub)}</p></div><button class="icon-btn" data-member-action="close" aria-label="Close dialog">${icon("x")}</button></header><div class="modal-body">${body}</div></section></div>`;
    document.body.classList.add("body-lock");
    ($(".modal input") || $(".modal textarea") || $(".modal button"))?.focus();
    syncWakeLock();
  }
  function close() {
    const focus = modalFocus;
    $("#modal-root").innerHTML = "";
    document.body.classList.remove("body-lock");
    modalFocus = null;
    if (focus?.isConnected) focus.focus();
    syncWakeLock();
    if (dayKey() !== TODAY) setTimeout(() => refreshIfNewDay(), 1500);
  }
  const footer = (label) =>
    `<p class="form-error" role="alert"></p><div class="modal-footer">${btn("Cancel", "close")}<button class="btn primary" type="submit">${label}${icon("check")}</button></div>`;
  const actions = {
    logout,
    close,
    theme: (el) => {
      setTheme(el.dataset.mode);
      render();
    },
    install: async () => {
      const prompt = window.stcInstallPrompt;
      if (!prompt) return;
      window.stcInstallPrompt = null;
      await prompt.prompt();
      render();
    },
    menu: () => {
      $(".sidebar").classList.add("open");
      $(".menu-scrim").classList.add("open");
    },
    "menu-close": () => {
      $(".sidebar")?.classList.remove("open");
      $(".menu-scrim")?.classList.remove("open");
    },
    water: async () => {
      await update("water");
      toast("250 ml logged. Keep it flowing.");
    },
    metric: (el) => {
      resultKind = el.dataset.value;
      render();
    },
    board: (el) => {
      board = el.dataset.value;
      render();
    },
    checkin: () =>
      modal(
        "A few words for your coach.",
        "What’s going well, and where could a little support help?",
        `<form id="member-checkin"><label class="field"><span>Your check-in</span><textarea name="text" maxlength="2000" required placeholder="How has training felt this week?">${esc(member().checkin || "")}</textarea></label>${footer("Send check-in")}</form>`,
      ),
    kudos: async (el) => {
      await update("kudos", { id: el.dataset.id });
    },
    "start-workout": (el) => {
      const pid = el?.dataset?.programme || plan()?.id;
      const p = pid ? plan(pid) : plan();
      if (!p) return;
      // A specific day chip carries its slot; the main button opens the active one.
      const plan7 = weekPlan(p);
      const slot =
        (el?.dataset?.slot !== undefined && el?.dataset?.slot !== "" && plan7.find((s) => s.k === Number(el.dataset.slot))) ||
        activeSlot(p) ||
        null;
      const ws = slot ? slot.sess : currentSession(p);
      const catchUp = slot && slot.state === "missed";
      modal(
        catchUp ? `Catch up — ${dateLabel(slot.date)}’s session.` : "Today’s session.",
        `${p.name}${ws ? " · " + ws.name : ""}`,
        `<form id="member-workout" data-programme="${esc(p.id)}"${slot ? ` data-slot="${slot.k}"` : ""}>${ws?.focus ? `<p class="session-focus">${esc(ws.focus)}</p>` : ""}${sessionForm(p, ws, slot)}<div class="session-save"><span class="session-progress" role="status"></span>${footer("Save session")}</div></form>`,
      );
      restoreDraft();
    },
    exercise: (el) => {
      const ex = data.exercises.find((e) => e.id === el.dataset.id);
      if (!ex) return;
      const videoMarkup = (empty) => {
        const m = String(ex.videoUrl || "").match(/(?:youtu\.be\/|v=|embed\/|shorts\/)([A-Za-z0-9_-]{11})/);
        if (m)
          return `<iframe class="video-player" style="aspect-ratio:16/9;border:0" src="https://www.youtube-nocookie.com/embed/${m[1]}" title="Exercise demonstration" allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen loading="lazy" referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
        if (ex.video)
          return `<video class="video-player" controls playsinline preload="metadata" src="/api/videos/${encodeURIComponent(ex.id)}"></video>`;
        return empty
          ? '<div class="video-empty">' + icon("dumbbell") + "<h3>Your coach’s technique guide.</h3><p>A video demonstration will appear here when your coach adds one.</p></div>"
          : "";
      };
      if (el.closest("#member-workout")) {
        const row = el.closest(".workout-row");
        const existing = row.querySelector(".inline-technique");
        if (existing) {
          existing.remove();
          return;
        }
        const guide = document.createElement("div");
        guide.className = "inline-technique";
        guide.innerHTML = `${videoMarkup(false)}<ol class="technique-list">${ex.cues.map((c) => `<li>${esc(c)}</li>`).join("")}</ol>`;
        row.append(guide);
        return;
      }
      modal(
        ex.name,
        `${ex.equipment} · ${ex.prescription}`,
        `${videoMarkup(true)}<h3 style="margin-top:20px">Coach it well.</h3><ol class="technique-list">${ex.cues.map((c) => `<li>${esc(c)}</li>`).join("")}</ol>`,
      );
    },
    meal: () =>
      modal(
        "What’s on the plate?",
        "Log a meal to keep a clear picture of the day.",
        `<form id="member-meal"><label class="field"><span>Meal name</span><input name="name" required maxlength="120"></label><div class="form-grid"><label class="field"><span>Meal</span><select name="type"><option>Breakfast</option><option>Lunch</option><option>Dinner</option><option>Snack</option></select></label>${[
          ["calories", "Energy (kcal)"],
          ["protein", "Protein (g)"],
          ["carbs", "Carbs (g)"],
          ["fat", "Fats (g)"],
        ]
          .map(
            ([key, label]) =>
              `<label class="field"><span>${label}</span><input name="${key}" type="number" min="0" max="10000" step="0.1" required></label>`,
          )
          .join("")}</div>${footer("Log food")}</form>`,
      ),
    result: (el) => {
      if (el?.dataset.kind) resultKind = el.dataset.kind;
      return modal(
        "Make progress visible.",
        "A benchmark is a starting point, not a judgement.",
        `<form id="member-result"><label class="field"><span>Measurement</span><select name="kind" id="member-kind">${[...weeklyTests(TODAY).map((t) => t.kind), "Body weight"].map((k) => { const t = testByKind(k); const unit = !t ? "kg" : t.unit === "s" ? "seconds" : t.unit; return `<option value="${esc(k)}" ${k === resultKind ? "selected" : ""}>${esc(k)} · ${unit}</option>`; }).join("")}</select></label><p class="field-help" style="margin:-6px 0 12px">This week's three club tests rotate every Monday — log them to join the board. Whole numbers for reps and seconds. Body weight stays private.</p><div class="form-grid"><label class="field"><span>Result</span><input name="value" type="number" min="0.1" max="10000" step="0.1" required></label><label class="field"><span>Date</span><input name="date" type="date" max="${TODAY}" value="${TODAY}" required></label></div>${footer("Save result")}</form>`,
      );
    },
    password: () =>
      modal(
        "A fresh password.",
        "Update your sign-in details.",
        `<form id="member-password"><label class="field"><span>Current password</span><input name="current" type="password" autocomplete="current-password" required></label><label class="field"><span>New password</span><input name="password" type="password" autocomplete="new-password" minlength="12" maxlength="512" required></label>${footer("Update password")}</form>`,
      ),
  };
  document.addEventListener("click", async (e) => {
    const navEl = e.target.closest("[data-member-nav]"),
      button = e.target.closest("[data-member-action]");
    try {
      if (e.target.closest(".skip-link")) {
        e.preventDefault();
        $("#main").focus();
        return;
      }
      // Tapping a movement's name marks every set of it done (or clears them).
      const wrow = e.target.closest("#member-workout .workout-row");
      if (wrow && !button && e.target.closest(".workout-title")) {
        const ticks = [...wrow.querySelectorAll(".set-tick")];
        const all = ticks.every((t) => t.checked);
        for (const t of ticks) t.checked = !all;
        syncSessionForm();
        saveDraft();
        return;
      }
      if (navEl) {
        e.preventDefault();
        await go(navEl.dataset.memberNav);
      } else if (button) {
        button.disabled = true;
        try {
          await actions[button.dataset.memberAction]?.(button);
        } finally {
          if (button.isConnected) button.disabled = false;
        }
      } else if (e.target.classList.contains("modal-backdrop")) close();
    } catch (error) {
      if (error?.queued) return;
      toast(error.message);
    }
  });
  document.addEventListener("input", (e) => {
    if (e.target.id === "member-exercise-search")
      $("#member-exercises").innerHTML = exerciseCards(e.target.value);
    // Typing a load or a result for a set means you did it: tick that set.
    if (e.target.matches('#member-workout input[name^="w|"], #member-workout input[name^="v|"]')) {
      const row = e.target.closest(".set-row");
      const tick = row?.querySelector(".set-tick");
      if (tick && e.target.value !== "") tick.checked = true;
      // A load typed for one set carries down to the later sets still blank
      // (or still showing the carried value), so it is only typed once.
      if (e.target.name.startsWith("w|")) {
        for (let next = row.nextElementSibling; next; next = next.nextElementSibling) {
          const w = next.querySelector('input[name^="w|"]');
          if (!w || next.querySelector(".set-tick")?.checked) continue;
          if (w.value === "" || w.dataset.carried) {
            w.value = e.target.value;
            w.dataset.carried = "1";
          }
        }
      }
    }
    if (e.target.matches?.(".set-tick") && e.target.checked) navigator.vibrate?.(8);
    if (e.target.closest("#member-workout")) {
      syncSessionForm();
      saveDraft();
    }
  });
  document.addEventListener("submit", async (e) => {
    const form = e.target;
    if (!form.id.startsWith("member-")) return;
    e.preventDefault();
    const f = new FormData(form);
    const value = (k) => String(f.get(k) || "").trim();
    const submit = form.querySelector("button[type=submit]");
    submit.disabled = true;
    try {
      if (form.id === "member-workout") {
        // Only the Save button saves the session. Anything else that manages
        // to submit the form (a stray button, the keyboard) is ignored.
        if (e.submitter && e.submitter !== submit) return;
        const programmeId = form.dataset.programme || plan()?.id;
        const p = plan(programmeId);
        const slotK = form.dataset.slot !== undefined && form.dataset.slot !== "" ? Number(form.dataset.slot) : undefined;
        const slot = slotK !== undefined ? weekPlan(p).find((s) => s.k === slotK) : null;
        const sess = slot ? slot.sess : currentSession(p);
        // Gather every ticked set, movement by movement.
        const byExercise = new Map();
        for (const row of form.querySelectorAll(".workout-row")) {
          const sets = [];
          for (const tick of row.querySelectorAll(".set-tick:checked")) {
            const [, key, n] = tick.name.split("|");
            const w = Number(form.elements[`w|${key}|${n}`]?.value) || 0;
            const v = Number(form.elements[`v|${key}|${n}`]?.value) || 0;
            sets.push({ w: Math.min(1000, Math.max(0, w)), v: Math.min(100000, Math.max(1, v)) });
          }
          if (!sets.length) continue;
          const entry = byExercise.get(row.dataset.ex) || { exercise: row.dataset.ex, unit: row.dataset.unit, sets: [] };
          entry.sets.push(...sets);
          entry.sets = entry.sets.slice(0, 12);
          byExercise.set(row.dataset.ex, entry);
        }
        const entries = [...byExercise.values()];
        if (!entries.length) {
          throw Error("Tick the sets you did, then press Save session.");
        }
        const total = sessionMovementIds(p, sess).length;
        // Personal bests are judged against everything logged before this save.
        const bests = personalBests(entries);
        await update("workout", {
          programmeId,
          ...(slotK !== undefined ? { session: slotK } : {}),
          completed: entries.map((en) => en.exercise),
          total,
          entries,
          feel: Number(f.get("feel")) || undefined,
          rpe: Number(f.get("rpe")) || undefined,
          note: value("note") || undefined,
        });
        clearDraft();
        close();
        const merged = data.logs.find(
          (l) =>
            l.date === TODAY &&
            l.programme === programmeId &&
            (slotK !== undefined ? l.session === slotK : l.session === undefined),
        );
        const doneCount = merged?.completedCount ?? entries.length;
        const totalCount = merged?.exerciseCount ?? (total || 1);
        celebrate(doneCount, totalCount, bests);
      }
      if (form.id === "member-checkin") {
        await update("checkin", { text: value("text") });
        close();
        toast("Check-in shared with your coach.");
      }
      if (form.id === "member-meal") {
        await update("meal", {
          name: value("name"),
          type: value("type"),
          calories: Number(f.get("calories")),
          protein: Number(f.get("protein")),
          carbs: Number(f.get("carbs")),
          fat: Number(f.get("fat")),
        });
        close();
        toast("Meal logged.");
      }
      if (form.id === "member-result") {
        await update("result", {
          kind: value("kind"),
          date: value("date"),
          value: Number(f.get("value")),
        });
        resultKind = value("kind");
        render();
        close();
        toast("Result saved.");
      }
      if (form.id === "member-privacy") {
        await update("privacy", { optIn: f.has("optIn") });
        toast("Your sharing preference is saved.");
      }
      if (form.id === "member-password") {
        await api("/api/password", {
          method: "POST",
          body: { current: value("current"), password: value("password") },
        });
        close();
        toast("Password updated.");
      }
    } catch (error) {
      if (error?.queued) return;
      let target = form.querySelector(".form-error");
      if (!target) {
        target = document.createElement("p");
        target.className = "form-error";
        target.setAttribute("role", "alert");
        form.append(target);
      }
      target.textContent = error.message;
    } finally {
      if (submit.isConnected) submit.disabled = false;
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.matches?.("#member-workout input")) {
      e.preventDefault();
      const inputs = [...document.querySelectorAll('#member-workout input[type="number"]')];
      const next = inputs[inputs.indexOf(e.target) + 1];
      if (next) {
        next.focus();
        next.select?.();
      } else e.target.blur();
      return;
    }
    if (e.key === "Escape") {
      close();
      actions["menu-close"]();
    }
    if (e.key === "Tab" && $(".modal")) {
      const focusable = [
          ...document.querySelectorAll(
            ".modal button:not([disabled]),.modal input,.modal select,.modal textarea",
          ),
        ].filter((e) => e.getClientRects().length),
        first = focusable[0],
        last = focusable.at(-1);
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });
  window.addEventListener("popstate", () => go(location.hash.slice(1)));
  setInterval(async () => {
    // With nothing queued, a tiny uncached request is the only way to notice
    // the signal has come back (the service worker answers the rest offline).
    if (noSignal && !readQueue().length && document.visibilityState === "visible") {
      try {
        if ((await fetch("/api/health", { cache: "no-store" })).ok) noSignal = false;
      } catch {}
      syncPill();
    }
    if (
      document.visibilityState !== "visible" ||
      $(".modal") ||
      document.activeElement?.matches("input,textarea,select")
    )
      return;
    try {
      if (readQueue().length) await flushQueue();
      data = (await api("/api/workspace")).workspace;
      normalizeMember(data);
      if (route === "club") rows = (await api("/api/leaderboard")).rows;
      render();
    } catch {}
  }, 20000);
  // "Today" is fixed when the page loads. If the app is still open the next
  // day, yesterday's finished session would show as "Done today" and block
  // logging, so start fresh as soon as nothing is being typed.
  function refreshIfNewDay() {
    if (dayKey() === TODAY || document.visibilityState !== "visible") return;
    if ($(".modal") || document.activeElement?.matches("input,textarea,select")) return;
    location.reload();
  }
  document.addEventListener("visibilitychange", refreshIfNewDay);
  setInterval(refreshIfNewDay, 60000);
  window.addEventListener("stc-installable", () => {
    if (route === "account" && !$(".modal")) render();
  });
  go(location.hash.slice(1));
  flushQueue();
  // First visit, nothing logged yet: three lines on how this works, then train.
  const WELCOME_KEY = "stc-welcomed-" + session.user.id;
  let welcomed = true;
  try {
    welcomed = !!localStorage.getItem(WELCOME_KEY);
  } catch {}
  if (!welcomed && !data.logs.length && !data.locked) {
    const p = plan();
    try {
      localStorage.setItem(WELCOME_KEY, "1");
    } catch {}
    modal(
      `Welcome to the club, ${member().name.split(" ")[0]}.`,
      "Three things, then you train.",
      `<ol class="welcome-steps"><li><strong>${p ? "Your block is " + esc(p.name) + "." : "Your coach will set your block."}</strong><span>${p ? `${p.weeks} weeks, ${p.frequency} sessions a week. Everyone starts by building the base. Your coach moves you up when you are ready.` : "Send a check-in to tell them your goals."}</span></li><li><strong>Sessions run in groups.</strong><span>Warm up, then work down each group and repeat it for the rounds shown. Tap any movement for the video. Tick each set as you go, then save.</span></li><li><strong>It gets harder on purpose.</strong><span>The plan changes every couple of weeks. The app always tells you what this week is about and how hard to push.</span></li></ol><div class="modal-footer">${btn("Look around first", "close", "x", "")}${p ? btn("Start my first session", "start-workout", "arrow", "primary", `data-programme="${esc(p.id)}"`) : ""}</div>`,
    );
  }
  syncPill();
}
