(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const config = window.SANGDAM_CONFIG || {};
  const URL_ = (config.SCRIPT_URL || "").trim();
  const CLOSED = config.CLOSED_DATES || [];
  const connected = /^https:\/\/script\.google\.com\/.+\/exec$/.test(URL_);
  const WEEKS = 4; // 이번 주부터 몇 주 뒤까지 고를 수 있는지

  const FIELDS = ["grade", "classNo", "number", "name", "date", "period", "content"];
  const form = $("form");
  const START_SAY = $("say").textContent;

  // 선택지 만들기
  const chip = (name, value, text, label, disabled) =>
    `<label class="chip"><input type="radio" name="${name}" value="${value}" aria-label="${label}" aria-describedby="err-${name}"${disabled ? " disabled" : ""}><span>${text}</span></label>`;
  const chips = (name, count, unit, show) => Array.from({ length: count }, (_, i) =>
    chip(name, i + 1, i + 1 + (show ? unit : ""), i + 1 + unit)).join("");
  $("grades").innerHTML = chips("grade", 3, "학년");
  $("classes").innerHTML = chips("classNo", 7, "반");
  $("periods").innerHTML = chips("period", 9, "교시", true);
  for (let i = 1; i <= 32; i++) $("number").add(new Option(i + "번", i));

  // 날짜는 기기 시간대와 상관없이 한국 날짜로 계산합니다.
  const DAY = 86400000;
  const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
  const todayIso = () => iso(Date.now() + 9 * 3600000);
  function dateText(s) {
    const d = new Date(s + "T00:00:00Z");
    return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 ${"일월화수목금토"[d.getUTCDay()]}요일`;
  }
  function drawDays() {
    const today = todayIso();
    const t = Date.parse(today + "T00:00:00Z");
    const dow = new Date(t).getUTCDay();
    // 주말에는 다음 주 월요일부터 보여 줍니다.
    const monday = t + (dow === 0 ? 1 : dow === 6 ? 2 : 1 - dow) * DAY;
    let html = "";
    for (let w = 0; w < WEEKS; w++) {
      for (let i = 0; i < 5; i++) {
        const s = iso(monday + (w * 7 + i) * DAY);
        const [, m, d] = s.split("-").map(Number);
        html += chip("date", s, `${m}/${d}`, dateText(s), s < today || CLOSED.includes(s));
      }
    }
    $("days").innerHTML = html;
  }

  function read() {
    const data = new FormData(form);
    return Object.fromEntries(FIELDS.map((f) => [f, String(data.get(f) || "").trim()]));
  }

  // 채운 칸만큼 전등이 밝아지고, 고른 날짜와 시간을 보여 줍니다.
  function light(n) {
    $("room").style.setProperty("--light", (0.12 + 0.68 * n / FIELDS.length).toFixed(2));
  }
  function update() {
    const v = read();
    light(FIELDS.filter((f) => v[f]).length);
    const when = [v.date && dateText(v.date), v.period && v.period + "교시"].filter(Boolean).join(" ");
    const say = when ? "희망 시간: " + when : START_SAY;
    if ($("say").textContent !== say) $("say").textContent = say;
  }

  function mark(field, bad) {
    $("err-" + field).hidden = !bad;
    form.querySelector(`[data-field=${field}]`).classList.toggle("bad", bad);
    form.querySelectorAll(`[name=${field}]`).forEach((el) => el.setAttribute("aria-invalid", String(bad)));
  }
  function fail(message) {
    $("fail").textContent = message;
    $("fail").hidden = !message;
  }

  form.addEventListener("input", (e) => {
    const f = e.target.name;
    if (!f) return;
    if (read()[f]) mark(f, false);
    update();
  });

  // 같은 내용을 다시 보낼 때는 같은 id를 써서 두 번 저장되지 않게 합니다.
  let last = { key: "", id: "" };
  function idFor(entry) {
    const key = JSON.stringify(entry);
    if (key !== last.key) {
      const bytes = crypto.getRandomValues(new Uint8Array(16));
      last = { key, id: Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("") };
    }
    return last.id;
  }

  async function post(entry) {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 40000);
    try {
      // text/plain이어야 Apps Script가 사전 요청(CORS preflight) 없이 받습니다.
      const res = await fetch(URL_, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ ...entry, id: idFor(entry) }),
        signal: stop.signal
      });
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  let sending = false;
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (sending) return;
    fail("");
    const entry = read();
    const missing = FIELDS.filter((f) => !entry[f]);
    FIELDS.forEach((f) => mark(f, missing.includes(f)));
    if (missing.length) {
      const first = form.querySelector(`[name=${missing[0]}]:enabled`);
      if (first) first.focus({ preventScroll: true });
      form.querySelector(`[data-field=${missing[0]}]`).scrollIntoView({ block: "center" });
      return;
    }
    if (entry.date < todayIso()) {
      drawDays();
      update();
      mark("date", true);
      return fail("고른 날짜가 지났어요. 날짜를 다시 골라 주세요.");
    }
    if (!connected) return fail("아직 선생님의 스프레드시트와 연결되지 않아 신청할 수 없어요. 선생님께 알려 주세요.");

    sending = true;
    $("send").disabled = true;
    $("send").textContent = "신청하는 중이에요";
    try {
      const result = await post(entry);
      if (result.ok) finish(entry);
      else if (result.code === "BUSY") fail("지금 신청하는 친구가 많아요. 잠시 뒤 다시 눌러 주세요.");
      else fail("저장하지 못했어요. 다시 눌러도 안 되면 선생님께 알려 주세요.");
    } catch (err) {
      fail("신청됐는지 확인하지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요. 적은 내용은 그대로 있어요.");
    } finally {
      sending = false;
      $("send").disabled = false;
      $("send").textContent = "상담 신청하기";
    }
  });

  function finish(entry) {
    $("doneWhen").textContent = `희망 시간: ${dateText(entry.date)} ${entry.period}교시`;
    // 함께 쓰는 기기에 앞 친구의 글이 남지 않게 바로 지웁니다.
    form.reset();
    last = { key: "", id: "" };
    form.hidden = true;
    $("done").hidden = false;
    $("say").textContent = "이야기를 꺼내 줘서 고마워요.";
    light(FIELDS.length);
    window.scrollTo(0, 0);
    $("doneTitle").focus({ preventScroll: true });
  }

  function restart() {
    form.reset();
    drawDays();
    FIELDS.forEach((f) => mark(f, false));
    fail("");
    $("doneWhen").textContent = "";
    $("done").hidden = true;
    form.hidden = false;
    update();
    window.scrollTo(0, 0);
  }
  $("again").addEventListener("click", restart);
  window.addEventListener("pageshow", (e) => { if (e.persisted) restart(); });

  $("notice").hidden = connected;
  restart();
})();
