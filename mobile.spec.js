import { test, expect } from "@playwright/test";
test("mobile preview", async ({ page: p }) => {
  await p.goto("http://127.0.0.1:5186/?demo");
  const click = (name) => p.getByRole("button", { name, exact: true }).click();
  for (const width of [320, 375, 390]) {
    await p.setViewportSize({ width, height: 844 });
    for (const name of ["美股 2", "加密 1", "台股 2", "全部 5"]) {
      await click(name);
      expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBe(
        width,
      );
    }
  }
  await expect(p.locator("strong")).toHaveText("NT$363,086");
  await p.screenshot({ path: "screenshots/home.png" });
  await p.evaluate(() => window.scrollTo(0, 825));
  await p.screenshot({ path: "screenshots/holdings.png" });
  await click("隱藏金額");
  await expect(p.locator("main")).not.toContainText("363,086");
  await click("顯示金額");
  await click("設定");
  await p.getByLabel("主要貨幣").selectOption("USD");
  await click("返回");
  await expect(p.locator("strong")).toContainText("US$");
  await click("通知中心");
  await click("返回");
  const toggle = p.getByRole("switch", { name: "AAPL停損" });
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
});
test("position lifecycle", async ({ page: p }) => {
  p.setDefaultTimeout(3000);
  await p.setViewportSize({ width: 390, height: 844 });
  await p.goto("http://127.0.0.1:5186/?demo");
  const d = p.getByRole("dialog"),
    click = (name) => d.getByRole("button", { name, exact: true }).click(),
    fill = (s, v) => d.getByLabel(s).fill(v);
  await p.getByText("新增持倉", { exact: true }).click();
  await p.screenshot({ path: "screenshots/add.png" });
  await fill("代號", "NVDA");
  await fill("數量", "2");
  await fill("平均成本", "100");
  await d.getByRole("switch", { name: "風險報酬管理" }).click();
  await expect(d.getByLabel("風險百分比")).toHaveValue("5");
  await fill("風險百分比", "9");
  await fill("風險報酬比", "2");
  const toggle = d.getByRole("switch", { name: "風險報酬管理" });
  await toggle.click();
  await toggle.click();
  await expect(d.getByLabel("風險百分比")).toHaveValue("5");
  await expect(d.getByLabel("風險報酬比")).toHaveValue("3");
  await expect(d.getByLabel("停損點")).toHaveValue("95");
  await expect(d.getByLabel("停利點")).toHaveValue("115");
  await d.getByRole("switch", { name: "停損通知" }).click();
  await click("儲存");
  const card = p.locator(".holding").filter({ hasText: "NVDA" });
  await card.getByText("編輯", { exact: true }).first().click();
  await expect(d.getByLabel("平均成本")).not.toBeEditable();
  await p.screenshot({ path: "screenshots/edit.png" });
  await click("儲存");
  await card.locator("summary").click();
  const trade = async (q, side) => {
    await card.getByText("新增交易").click();
    await click(side);
    await fill("交易數量", q);
    await fill("價格", "120");
    await click("儲存交易");
  };
  await trade("2", "買入");
  await expect(card.locator("footer")).toContainText("平均成本110");
  await expect(card).toContainText("104.5");
  await trade("5", "賣出");
  await expect(d.getByRole("alert")).toContainText("超過");
  await fill("交易數量", "1");
  await click("儲存交易");
  await expect(card.locator("footer")).toContainText("合計數量3");
  await card.locator("tbody").last().getByText("編輯").click();
  await fill("交易數量", "2");
  await click("儲存交易");
  await expect(card.locator("footer")).toContainText("合計數量2");
  await card.locator("tbody").last().getByText("刪除").click();
  await click("確認刪除");
  await expect(card.locator("footer")).toContainText("合計數量4");
  for (const width of [320, 360, 375, 390]) {
    await p.setViewportSize({ width, height: 844 });
    const date = card.locator("tbody").last().locator("td").first();
    await expect(date).toHaveText(/^\d{4}-\d{2}-\d{2}$/);
    expect(
      await date.evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return (
          range.getClientRects().length === 1 &&
          el.scrollWidth <= el.clientWidth
        );
      }),
    ).toBe(true);
  }
  await card.scrollIntoViewIfNeeded();
  await card.screenshot({ path: "screenshots/ledger.png" });
  await card.locator(".actions").getByText("刪除").click();
  await click("確認刪除");
  await expect(card).toHaveCount(0);
});
test("settings and notification center", async ({ page: p }) => {
  p.setDefaultTimeout(3000);
  await p.setViewportSize({ width: 390, height: 844 });
  await p.goto("http://127.0.0.1:5186/?demo");
  const click = (name) => p.getByRole("button", { name, exact: true }).click();
  await click("通知中心");
  await expect(p.locator(".inbox footer")).toHaveCount(0);
  await p.screenshot({ path: "screenshots/inbox.png" });
  await click("系統訊息");
  await expect(p.locator(".notice")).toHaveCount(2);
  await click("個股訊息");
  await expect(p.locator(".notice")).toHaveCount(3);
  await click("返回");
  await click("設定");
  await p.screenshot({ path: "screenshots/settings.png", fullPage: true });
  await click("美股");
  await p.getByLabel("外觀").selectOption("light");
  await p.getByLabel("Risk %").fill("7");
  await p.getByLabel("Reward ratio").fill("4");
  await click("儲存預設值");
  await click("送到通知中心");
  await click("返回");
  await expect(p.locator("nav")).not.toContainText("美股");
  await click("通知中心");
  await expect(p.locator(".notice")).toHaveCount(6);
  await p.reload();
  await click("新增持倉");
  await p.getByRole("switch", { name: "風險報酬管理" }).click();
  await expect(p.getByLabel("風險百分比")).toHaveValue("7");
  await expect(p.getByLabel("風險報酬比")).toHaveValue("4");
  await click("關閉");
  const msft = p.locator(".holding").filter({ hasText: "MSFT" });
  const edit = () => msft.locator(".actions").getByText("編輯").click();
  await edit();
  await p.getByRole("switch", { name: "風險報酬管理" }).click();
  await expect(p.getByLabel("風險百分比")).toHaveValue("7");
  await expect(p.getByLabel("風險報酬比")).toHaveValue("4");
  await expect(p.getByLabel("停利點")).toHaveValue("537.6");
  await p.getByLabel("風險百分比").fill("6");
  await p.getByLabel("風險報酬比").fill("2");
  await click("儲存");
  await edit();
  await expect(p.getByLabel("風險百分比")).toHaveValue("6");
  await expect(p.getByLabel("風險報酬比")).toHaveValue("2");
  await click("關閉");
  await click("設定");
  await p.getByLabel("語言").selectOption("en");
  await click("Back");
  await expect(p.locator(".summary")).toContainText("Total assets");
});
test("digest, system details and time zones", async ({ page: p }) => {
  p.setDefaultTimeout(3000);
  await p.setViewportSize({ width: 390, height: 844 });
  await p.goto("http://127.0.0.1:5186/?demo");
  const click = (name) => p.getByRole("button", { name, exact: true }).click();
  await click("設定");
  await pickZone(p, "Asia/Taipei");
  await expect(p.locator(".schedule")).toContainText("21:00");
  await expect(p.locator(".schedule")).toContainText("22:00");
  await p.locator(".schedule").screenshot({ path: "screenshots/schedule.png" });
  await click("返回");
  await click("通知中心");
  await click("個股訊息");
  await p.locator(".notice h2 button").first().click();
  await expect(p.locator(".detail dl")).toHaveCount(2);
  await expect(p.locator(".detail footer")).toHaveCount(0);
  await p.screenshot({ path: "screenshots/digest.png" });
  await p.setViewportSize({ width: 320, height: 720 });
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );
  await click("加密");
  await expect(p.locator(".detail dl")).toHaveCount(1);
  await click("美股");
  await expect(p.locator(".detail dl").last()).toContainText("+14.87%");
  await p.screenshot({ path: "screenshots/us-news.png", fullPage: true });
  await click("返回");
  await click("系統訊息");
  await p.locator(".notice h2 button").first().click();
  const detail = p.locator(".detail article");
  await expect(detail).toContainText("222.00");
  await expect(detail).toContainText("停損通知不受影響");
  await click("返回");
  await click("AAPL 停損通知已觸發・已自動關閉");
  await expect(detail).toContainText("停損通知：已觸發（已自動關閉）");
  await expect(detail).toContainText("停損點 US$195.00");
  await expect(detail).toContainText("停利通知不受影響");
  await expect(detail).toContainText("打開停損開關");
  await click("返回");
  await click("返回");
  await click("設定");
  await pickZone(p, "America/New_York");
  await p.getByLabel("加密貨幣排程").selectOption("daily");
  await p.getByLabel("每日時間").fill("07:30");
  await click("返回");
  await click("通知中心");
  await expect(p.locator(".kind2 time")).toHaveText([
    "19:30",
    "19:30",
    "09:00",
  ]);
});
test("fixed zone survives device mode", async ({ page: p }) => {
  p.setDefaultTimeout(3000);
  await p.setViewportSize({ width: 320, height: 720 });
  await p.goto("http://127.0.0.1:5186/?demo");
  const settings = () =>
    p.getByRole("button", { name: "設定", exact: true }).click();
  await settings();
  const zone = p.getByRole("button", { name: "通知時區" }),
    mode = p.getByLabel("時區模式");
  await pickZone(p, "Asia/Taipei");
  await p.getByLabel("加密貨幣排程").selectOption("daily");
  await expect(p.locator(".daily-preview")).toContainText("台北時間 08:30");
  await p
    .locator("article")
    .filter({ hasText: "手機推播" })
    .screenshot({ path: "screenshots/timezone.png" });
  await pickZone(p, "Asia/Tokyo");
  await mode.selectOption("device");
  await expect(zone).toBeDisabled();
  await p.reload();
  await settings();
  await expect(mode).toHaveValue("device");
  await mode.selectOption("fixed");
  await expect(p.locator(".daily-preview")).toContainText("東京時間 08:30");
});
async function pickZone(p, id) {
  await p.getByRole("button", { name: "通知時區" }).click();
  await p.getByRole("searchbox").fill(id);
  await p.getByRole("button", { name: id, exact: true }).click();
}
test("zone search", async ({ page: p }) => {
  await p.setViewportSize({ width: 320, height: 720 });
  await p.goto("http://127.0.0.1:5186/?demo");
  await p.getByRole("button", { name: "設定", exact: true }).click();
  await p.getByRole("button", { name: "通知時區" }).click();
  const list = p.locator(".zones button[aria-pressed]");
  console.log("Available zones", await list.count());
  expect(await list.count()).toBeGreaterThan(300);
  for (const term of ["巴黎", "Paris", "UTC+08:00"]) {
    await p.getByRole("searchbox").fill(term);
    expect(await list.count()).toBeGreaterThan(0);
  }
  await p.getByRole("searchbox").fill("新加坡");
  await p.getByRole("button", { name: "Asia/Singapore" }).click();
  await expect(p.locator(".zoneButton")).toContainText("Singapore");
});
test("edit requires a valid level per notification", async ({ page: p }) => {
  p.setDefaultTimeout(3000);
  await p.goto("http://127.0.0.1:5186/?demo");
  const card = p.locator(".holding").filter({ hasText: "MSFT" });
  await expect(card.getByRole("switch", { name: "MSFT停損" })).toBeDisabled();
  await card.locator(".actions").getByText("編輯").click();
  const d = p.getByRole("dialog"),
    stop = d.getByRole("switch", { name: "停損通知" }),
    target = d.getByRole("switch", { name: "停利通知" }),
    price = d.getByLabel("停損點");
  await expect(stop).toBeDisabled();
  await expect(target).toBeDisabled();
  for (const v of ["0", "-1", "abc"]) {
    await price.fill(v);
    await expect(stop).toBeDisabled();
  }
  await price.fill("500");
  await stop.click();
  await expect(target).toBeDisabled();
  await d.getByLabel("停利點").fill("700");
  await target.click();
  await price.clear();
  await expect(stop).toBeDisabled();
  await expect(stop).not.toBeChecked();
  await expect(target).toBeChecked();
  await d.getByText("儲存", { exact: true }).click();
  await expect(card.getByRole("switch", { name: "MSFT停損" })).toBeDisabled();
  const profit = card.getByRole("switch", { name: "MSFT停利" });
  await expect(profit).toBeChecked();
  const message = p.locator(".alert-confirmation");
  await expect(message).toHaveText("MSFT停利通知已開啟");
  await profit.click();
  await expect(message).toHaveText("MSFT停利通知已關閉");
  await expect(message.locator(".up")).toHaveCSS(
    "background-color",
    "rgb(255, 68, 55)",
  );
  await profit.click();
  await expect(message).toHaveText("MSFT停利通知已開啟");
  await card.locator(".actions").getByText("編輯").click();
  await price.fill("1");
  await stop.click();
  await target.click();
  await d.getByText("儲存", { exact: true }).click();
  await expect(message).toHaveText("MSFT停損通知已開啟，停利通知已關閉");
  await expect(message.locator("span")).toHaveCount(1);
  await expect(message.locator(".combined")).toHaveCSS(
    "background-color",
    "rgb(142, 155, 169)",
  );
  await card.locator(".actions").getByText("編輯").click();
  await target.click();
  await d.getByText("儲存", { exact: true }).click();
  await expect(message).toHaveText("MSFT停損、停利通知已開啟");
  await p.getByRole("button", { name: "設定", exact: true }).click();
  await p.locator(".colors").click();
  await p.getByRole("button", { name: "返回", exact: true }).click();
  await card.locator(".actions").getByText("編輯").click();
  await stop.click();
  await target.click();
  await d.getByText("儲存", { exact: true }).click();
  await expect(message).toHaveText("MSFT停損、停利通知已關閉");
  await expect(message.locator("span")).toHaveCount(1);
  await expect(message.locator(".combined")).toHaveCSS(
    "background-color",
    "rgb(142, 155, 169)",
  );
  await card.getByRole("switch", { name: "MSFT停損" }).click();
  await card.getByRole("switch", { name: "MSFT停損" }).click();
  await expect(message).toHaveText("MSFT停損通知已關閉");
  await expect(message.locator(".down")).toHaveCSS(
    "background-color",
    "rgb(255, 68, 55)",
  );
});

async function mockGoogle(p) {
  await p.route("**/api/v1/push", (r) =>
    r.fulfill({ json: { events: [], publicKey: null } }),
  );
  await p.route("**/trade-plans/quote?*", (route) =>
    route.fulfill({
      json: {
        data: {
          price: 12,
          previous: 10,
          name: "ABC",
          time: Date.now(),
          source: "test",
        },
      },
    }),
  );
  await p.route("**/trade-plans/exchange-rates", (route) =>
    route.fulfill({
      json: { data: { USD: "31", USDT: null, date: "2026-12-17" } },
    }),
  );
  let active = false;
  const data = { revision: 0, completed: false, prefs: null, holdings: [] };
  await p.route("**/api/v1/portfolio", (route) => {
    if (!active) return route.fulfill({ status: 401 });
    if (route.request().method() === "PUT") {
      const body = route.request().postDataJSON();
      if (body.revision !== data.revision)
        return route.fulfill({ status: 409 });
      if (body.kind === "settings") {
        data.prefs = body.prefs;
        data.completed = body.completed;
      } else {
        data.holdings = data.holdings.filter((h) => h.id !== body.asset.id);
        if (body.kind === "save") data.holdings.push(body.asset);
      }
      data.revision++;
    }
    return route.fulfill({ json: data });
  });

  await p.route("**/api/auth", (route) => {
    const method = route.request().method();
    if (method === "POST") active = route.request().postData() === "fixture";
    if (method === "DELETE") active = false;
    return route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(
        active
          ? {
              id: "fixture",
              email: "test@example.com",
              expires: Math.floor(Date.now() / 1000) + 3600,
            }
          : null,
      ),
    });
  });
  await p.route("https://accounts.google.com/gsi/client", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `
 let callback;
 window.google={accounts:{id:{initialize(options){callback=options.callback},renderButton(node,opts){
 const b=document.createElement('button');b.textContent=opts.locale==='en'?'Sign in with Google':'使用 Google 登入';b.onclick=()=>callback({credential:'fixture'});node.append(b)
 }}}}
 `,
    }),
  );
}

test("welcome preview", async ({ page: p }) => {
  await mockGoogle(p);
  await p.setViewportSize({ width: 390, height: 844 });
  await p.goto("http://127.0.0.1:5186/?welcome");
  await p.screenshot({ path: "screenshots/welcome.png" });
  await p.getByRole("button", { name: "EN", exact: true }).click();
  await p.getByText("Explore demo portfolio").click();
  await expect(p.locator(".summary")).toBeVisible();
  await p.getByRole("link", { name: "Back to sign-in" }).click();
  await expect(p.getByText("Sign in with Google")).toBeVisible();
});
test("first visit without demo data", async ({ page: p }) => {
  await mockGoogle(p);
  p.on("pageerror", (error) => {
    throw error;
  });
  p.setDefaultTimeout(3000);
  await p.setViewportSize({ width: 390, height: 844 });
  await p.goto("http://127.0.0.1:5186/?welcome");
  const click = (name) => p.getByText(name, { exact: true }).click();
  await click("使用 Google 登入");
  await expect(p.locator(".setup")).toBeVisible();
  await p.screenshot({ path: "screenshots/setup.png" });
  await p.getByLabel("主要貨幣").selectOption("USD");
  await click("台股");
  await click("下一步");
  await p.getByRole("button", { name: "返回" }).click();
  await expect(p.getByLabel("主要貨幣")).toHaveValue("USD");
  await click("下一步");
  await expect(p.getByText(/如何開啟|收合|加入主畫面|尚未串接/)).toHaveCount(0);
  await expect(p.getByText("進入持倉首頁")).toBeVisible();
  await p.screenshot({ path: "screenshots/notifications.png", fullPage: true });
  await click("進入持倉首頁");
  await expect(p.locator("strong")).toHaveText("US$0.00");
  await expect(p.locator("nav")).not.toContainText("台股");
  await p.screenshot({ path: "screenshots/empty.png" });
  await p.getByRole("button", { name: "通知中心" }).click();
  await expect(p.locator(".notice")).toHaveCount(0);
  await click("返回");
  await click("新增第一筆持倉");
  await p.getByLabel("代號").fill("ABC");
  await p.getByLabel("數量").fill("3");
  await p.getByLabel("平均成本").fill("10");
  await click("儲存");
  await expect(p.locator("strong")).toHaveText("US$36.00");
  await click("登出");
  await click("使用 Google 登入");
  await expect(p.locator("strong")).toHaveText("US$36.00");
  await p.reload();
  await expect(p.locator("strong")).toHaveText("US$36.00");
  await click("登出");
  await click("體驗持倉首頁");
  await expect(p.locator("strong")).toHaveText("NT$363,086");
});
for (const device of ["iPhone", "Android", "desktop", "standalone"]) {
  test("entry " + device, async ({ browser }) => {
    const p = await browser.newPage({
      userAgent: device === "standalone" ? "iPhone" : device,
      viewport: { width: 390, height: 844 },
    });
    await mockGoogle(p);
    p.setDefaultTimeout(3000);
    if (device === "standalone")
      await p.addInitScript(() =>
        Object.defineProperty(navigator, "standalone", { value: true }),
      );
    await p.goto("http://127.0.0.1:5186/");
    if (device === "iPhone" || device === "Android") {
      await expect(p.locator(".install")).toContainText(
        device === "iPhone" ? "Safari" : "Chrome",
      );
      if (device === "iPhone")
        await p.screenshot({ path: "screenshots/install.png" });
      if (device === "Android") {
        await p.evaluate(() =>
          window.dispatchEvent(
            Object.assign(new Event("beforeinstallprompt"), {
              prompt: async () => {},
              userChoice: Promise.resolve({ outcome: "dismissed" }),
            }),
          ),
        );
        await p.getByText("安裝 RiskLens", { exact: true }).click();
      }
      await p.getByText("繼續使用網頁版").click();
    }
    await expect(p.locator(".welcome")).toBeVisible();
    await p.goto("http://127.0.0.1:5186/?setup");
    await expect(p.locator(".welcome")).toBeVisible();
    await p.getByText("使用 Google 登入").click();
    await p.getByText("下一步").click();
    await p.getByText("進入持倉首頁").click();
    await expect(p.locator(".empty")).toBeVisible();
    await p.close();
  });
}
test("notification permission retry in settings", async ({ page: p }) => {
  await p.addInitScript(() => {
    let permission = "default",
      calls = 0;
    Object.defineProperty(window, "Notification", {
      value: {
        get permission() {
          return permission;
        },
        async requestPermission() {
          return (permission = ++calls === 1 ? "default" : "granted");
        },
      },
    });
  });
  await p.goto("http://127.0.0.1:5186/?demo");
  await p.getByRole("button", { name: "設定", exact: true }).click();
  const allow = p.getByRole("button", { name: "允許推播" });
  await allow.click();
  await expect(p.locator(".push-guide")).toContainText("請再試一次");
  await allow.click();
  await expect(p.locator(".push-guide")).toContainText("已允許通知");
});
test("blocked notifications can be rechecked", async ({ page: p }) => {
  await p.addInitScript(() => {
    Object.defineProperty(window, "Notification", {
      value: {
        permission: "denied",
        requestPermission() {
          throw Error("blocked");
        },
      },
    });
  });
  await p.goto("http://127.0.0.1:5186/?demo");
  await p.getByRole("button", { name: "設定", exact: true }).click();
  await expect(p.locator(".push-guide")).toContainText("通知已封鎖");
  await p.evaluate(() =>
    Object.defineProperty(Notification, "permission", { value: "granted" }),
  );
  await p.getByRole("button", { name: "重新檢查權限" }).click();
  await expect(p.locator(".push-guide")).toContainText("已允許通知");
});
test("compare language controls", async ({ page: p }) => {
  await p.setViewportSize({ width: 840, height: 740 });
  await p.goto("http://127.0.0.1:5186/?languages");
  await p.locator(".lang-picker>button").click();
  await p.screenshot({ path: "screenshots/languages.png", fullPage: true });
  await p.getByRole("button", { name: "English", exact: true }).click();
  await expect(p.locator(".identity p").first()).toContainText("Track");
  await p.getByText("繁中", { exact: true }).click();
  await expect(p.locator(".identity p").last()).toContainText("掌握");
  await p.setViewportSize({ width: 320, height: 720 });
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );
});
test("language selection carries from install to setup", async ({
  page: p,
}) => {
  await mockGoogle(p);
  await p.goto("http://127.0.0.1:5186/?install");
  await p.getByRole("button", { name: "EN", exact: true }).click();
  await p.reload();
  await p.getByText("Continue in browser").click();
  await expect(
    p.getByRole("button", { name: "EN", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await p.getByText("Sign in with Google").click();
  await expect(p.locator(".setup")).toBeVisible();
  await expect(p.getByLabel("Language")).toHaveValue("en");
});

test("auth endpoint rejects forged sessions and cross-origin requests", async ({
  request,
}) => {
  const url = "http://127.0.0.1:5186/api/auth";
  expect(await (await request.get(url)).json()).toBeNull();
  const headers = { "X-RiskLens": "1", Origin: new URL(url).origin };
  expect((await request.post(url, { headers, data: "forged" })).status()).toBe(
    401,
  );
  expect(
    (
      await request.post(url, {
        headers: { ...headers, Origin: "https://example.org" },
        data: "forged",
      })
    ).status(),
  ).toBe(403);
  const out = await request.delete(url, { headers });
  expect(out.headers()["set-cookie"]).toContain("Max-Age=0");
});

test("English position form follows language settings", async ({ page: p }) => {
  await p.setViewportSize({ width: 320, height: 720 });
  await p.goto("http://127.0.0.1:5186/?demo");
  const click = (name) =>
    p.getByRole("button", { name, exact: true }).click({ timeout: 4000 });
  await click("設定");
  await p.getByLabel("語言").selectOption("en");
  await click("Back");
  await click("Add position");
  const dialog = p.getByRole("dialog");
  await expect(
    dialog.getByRole("heading", { name: "Add position" }),
  ).toBeVisible();
  await click("Crypto");
  await dialog.getByLabel("Symbol").fill("ETHX");
  await dialog.getByLabel("Quantity (coins)").fill("2");
  await dialog.getByLabel("Avg. cost").fill("50");
  await expect(
    dialog.getByRole("switch", { name: "Stop-loss alert" }),
  ).toBeDisabled();
  await dialog.getByRole("switch", { name: "Risk / reward" }).click();
  await expect(dialog.getByLabel("Risk (%)")).toHaveValue("5");
  await expect(dialog).not.toContainText(/[\u4e00-\u9fff]/);
  expect(await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth)).toBe(
    true,
  );
  await dialog.getByLabel("Risk (%)").fill("101");
  await click("Save");
  await expect(dialog.getByRole("alert")).toContainText("Risk");
  await dialog.getByLabel("Risk (%)").fill("5");
  await click("Save");
  const holding = p.locator(".holding").filter({ hasText: "ETHX" });
  await holding
    .getByText("Transactions", { exact: false })
    .first()
    .click({ timeout: 3000 });
  await expect(holding).not.toContainText(/[\u4e00-\u9fff]/);
  await click("Add transaction");
  await expect(dialog).not.toContainText(/[\u4e00-\u9fff]/);
  await click("Close");
  await holding.locator(".actions").getByText("Edit").click();
  await expect(dialog).not.toContainText(/[\u4e00-\u9fff]/);
});

test("asset picker debounces and ranks exact symbols and names first", async ({
  browser,
}) => {
  const p = await browser.newPage({
    hasTouch: true,
    viewport: { width: 360, height: 760 },
  });
  p.setDefaultTimeout(4000);
  const requests = [];
  await p.route("**/asset-catalog?market=*", (route) => {
    const market = new URL(route.request().url()).searchParams.get("market");
    requests.push(market);
    const rows = {
      US: [
        ["NVDAA", "NVDA Corp"],
        ["NVD", "NVDA"],
        ["NVDA", "NVIDIA"],
        ["AAPL", "NVDA"],
      ],
      TW: [
        ["006208", "富邦台50"],
        ["0050", "元大台灣50"],
      ],
      CRYPTO: [
        ["ETHX", "Ether"],
        ["ETH", "Ethereum"],
      ],
    };
    return route.fulfill({
      json: {
        data: {
          assets: rows[market].map(([symbol, name]) => ({ symbol, name })),
          partial: false,
        },
      },
    });
  });
  await p.goto("http://127.0.0.1:5186/?demo");
  await p.getByText("新增持倉", { exact: true }).click();
  const d = p.getByRole("dialog"),
    input = d.getByRole("combobox"),
    options = d.getByRole("option");
  await p.clock.install();
  await p.clock.pauseAt(new Date(Date.now() + 1000));
  await input.fill("n");
  await p.clock.fastForward(200);
  await input.fill("nvda");
  await p.clock.fastForward(299);
  expect(requests).toEqual([]);
  await p.clock.resume();
  await expect(options.locator("b")).toHaveText(["NVDA", "NVD", "NVDAA"]);
  expect(requests).toEqual(["US"]);
  await options.first().tap();
  await expect(input).toHaveValue("NVDA");
  await expect(options).toHaveCount(0);
  await d.getByRole("button", { name: "台股" }).click();
  await expect(input).toHaveValue("");
  await input.fill("臺灣50");
  await expect(options.first()).toContainText("0050");
  await input.press("ArrowDown");
  await input.press("Enter");
  await expect(input).toHaveValue("0050");
  await d.getByRole("button", { name: "加密貨幣" }).click();
  await input.fill("eth/usdt");
  await expect(options.first()).toContainText("ETH/USDT");
  await input.press("Escape");
  await expect(d).toBeVisible();
  await expect(options).toHaveCount(0);
  await p.close();
});

test("home market selects the catalog and identical symbols stay independent", async ({
  page: p,
}) => {
  p.setDefaultTimeout(4000);
  const calls = [];
  await p.route("**/asset-catalog?market=*", (route) => {
    const market = new URL(route.request().url()).searchParams.get("market");
    calls.push(market);
    return route.fulfill({
      json: {
        data: {
          partial: false,
          assets: [
            {
              symbol: "BTC",
              name: market === "US" ? "Bitcoin ETF" : "Bitcoin",
            },
            { symbol: "ETH", name: "Ethereum" },
          ],
        },
      },
    });
  });
  await p.goto("http://127.0.0.1:5186/?demo");
  await p.locator("main > nav").getByRole("button", { name: /加密/ }).click();
  await p.getByText("新增持倉", { exact: true }).click();
  const d = p.getByRole("dialog"),
    field = d.getByRole("combobox");
  await expect(d.getByRole("button", { name: "加密貨幣" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(field).toHaveAttribute("placeholder", /加密貨幣/);
  await field.fill("ETH");
  await expect(d.getByRole("option")).toContainText("ETH/USDT");
  expect(calls).toEqual(["CRYPTO"]);
  await field.fill("BTC");
  await expect(d.getByRole("status")).toContainText("查無");
  await d.getByRole("button", { name: "美股" }).click();
  await expect(field).toHaveValue("");
  await field.fill("BTC");
  await d.getByRole("option", { name: /Bitcoin ETF/ }).click();
  expect(calls).toEqual(["CRYPTO", "US"]);
  await d.getByLabel("數量").fill("2");
  await d.getByLabel("平均成本").fill("20");
  await d.getByRole("button", { name: "儲存" }).click();
  await p.locator("main > nav").getByRole("button", { name: /全部/ }).click();
  const btc = p
    .locator(".holding")
    .filter({ has: p.getByText("BTC", { exact: true }) });
  await expect(btc).toHaveCount(2);
  await btc.first().locator(".actions").getByText("刪除").click();
  await d.getByText("確認刪除").click();
  await expect(btc).toHaveCount(1);
  await expect(btc).toContainText("Bitcoin");
});

test("changing market discards only the new holding draft", async ({
  page: p,
}) => {
  p.setDefaultTimeout(4000);
  await p.goto("http://127.0.0.1:5186/?demo");
  await p.getByText("新增持倉", { exact: true }).click();
  const d = p.getByRole("dialog");
  const market = (name) => d.getByRole("button", { name, exact: true }).click();
  const toggle = (name) => d.getByRole("switch", { name, exact: true });
  const fields = [
    d.getByRole("combobox"),
    ...["數量", "平均成本", "停損點", "停利點"].map((name) =>
      d.getByLabel(name),
    ),
  ];
  await market("美股");
  const values = ["XYZ", "2", "100", "90", "110"];
  for (const [i, f] of fields.entries()) await f.fill(values[i]);
  for (const name of ["停損通知", "停利通知"]) await toggle(name).click();
  await market("美股");
  for (const [i, f] of fields.entries()) await expect(f).toHaveValue(values[i]);
  await toggle("風險報酬管理").click();
  await d.getByLabel("風險百分比").fill("8");
  for (const name of ["加密貨幣", "美股"]) {
    await market(name);
    for (const f of fields) await expect(f).toHaveValue("");
    await expect(toggle("風險報酬管理")).not.toBeChecked();
    for (const side of ["停損通知", "停利通知"]) {
      await expect(toggle(side)).toBeDisabled();
      await expect(toggle(side)).not.toBeChecked();
    }
  }
  await toggle("風險報酬管理").click();
  await expect(d.getByLabel("風險百分比")).toHaveValue("5");
});

test("signed-in settings and positions persist in isolated local D1", async ({
  page: p,
}) => {
  const { localDatabase } = await import("./tests/local-db.js");
  const { ownerId, loadPortfolio, savePortfolio } =
    await import("./server/portfolio.js");
  const proxy = await localDatabase();
  try {
    let fx = "31.5";
    await p.route("**/trade-plans/exchange-rates", (route) =>
      route.fulfill({
        json: { data: { USD: fx, USDT: null, date: "2026-12-17" } },
      }),
    );
    let price = 110;
    await p.route("**/trade-plans/quote?*", (route) =>
      route.fulfill({
        json: {
          data: {
            price,
            previous: 100,
            time: Date.now(),
            name: "NVIDIA",
            source: "test",
          },
        },
      }),
    );
    const db = proxy.env.DB;
    const account = {
      id: "mobile-test",
      email: "mobile@example.com",
      expires: Math.floor(Date.now() / 1000) + 3600,
    };
    const user = await ownerId(db, account.id);
    await p.route("**/api/auth", (route) => route.fulfill({ json: account }));
    await p.route("**/asset-catalog?market=*", (route) =>
      route.fulfill({ json: { data: { assets: [], partial: true } } }),
    );
    await p.route("**/api/v1/portfolio", async (route) => {
      const req = route.request();
      expect(req.headers()["x-risklens-account"]).toBe(account.id);
      const json =
        req.method() === "PUT"
          ? await savePortfolio(db, user, req.postDataJSON())
          : await loadPortfolio(db, user);
      await route.fulfill({ json });
    });
    p.setDefaultTimeout(5000);
    await p.setViewportSize({ width: 390, height: 844 });
    const click = (name) =>
      p.getByRole("button", { name, exact: true }).click();
    await p.goto("http://127.0.0.1:5186/?portfolio");
    await click("下一步");
    await p.getByText("進入持倉首頁", { exact: true }).click();
    await click("設定");
    await p.getByLabel("外觀").selectOption("light");
    await p.getByLabel("Risk %").fill("7");
    await click("儲存預設值");
    await click("返回");
    await click("新增第一筆持倉");
    const d = p.getByRole("dialog");
    await d.getByLabel("代號").fill("NVDA");
    await d.getByLabel("數量").fill("2");
    await d.getByLabel("平均成本").fill("100");
    await d.getByRole("switch", { name: "風險報酬管理" }).click();
    await expect(d.getByLabel("停損點")).toHaveValue("93");
    await d.getByRole("switch", { name: "停損通知" }).click();
    const saved = p.waitForResponse(
      (r) =>
        r.request().method() === "PUT" &&
        r.request().postDataJSON().kind === "save",
    );
    await d.getByRole("button", { name: "儲存", exact: true }).click();
    await (await saved).finished();
    await expect(p.locator(".alert-confirmation")).toHaveText(
      "NVDA停損通知已開啟",
    );
    await p.evaluate(() => localStorage.clear());
    await p.reload();
    await expect(p.locator("html")).toHaveAttribute("data-theme", "light");
    const total = p.locator(".summary strong");
    await expect(total).toHaveText("NT$6,930");
    await expect(p.locator(".summary")).toContainText("US$220.00");
    fx = null;
    await click("更新報價");
    await expect(p.locator(".summary")).toContainText("匯率暫時無法取得");
    await expect(total).toHaveText("—");
    await p.locator("main > nav").getByRole("button", { name: /美股/ }).click();
    await expect(total).toHaveText("US$220.00");
    price = 120;
    fx = "33";
    await click("更新報價");
    await expect(p.locator(".summary")).toContainText("NT$7,920");
    await p.locator("main > nav").getByRole("button", { name: /全部/ }).click();
    await expect(total).toHaveText("NT$7,920");
    const card = p.locator(".holding").filter({ hasText: "NVDA" });
    await expect(card.getByRole("switch", { name: /停損/ })).toBeChecked();
    await card.getByText("編輯", { exact: true }).first().click();
    await expect(d.getByLabel("數量")).toHaveValue("2");
    await expect(d.getByLabel("平均成本")).toHaveValue("100");
    await expect(d.getByLabel("風險百分比")).toHaveValue("7");
    await expect(d.getByLabel("停損點")).toHaveValue("93");
  } finally {
    await proxy.dispose();
  }
});

test("mixed live quotes never include cost as a missing market price", async ({
  page: p,
}) => {
  const prices = { US: 10, CRYPTO: 20, TW: 100 };
  const holdings = ["US", "CRYPTO", "TW"].map((_, i) => ({
    m: i + 1,
    id: ["ABC", "ABC", "2330"][i],
    price: "5",
    risk: "",
    ratio: "3",
    rules: { 停損: { price: "", on: false }, 停利: { price: "", on: false } },
    entries: [{ side: "初始", date: "", price: "5", quantity: "1" }],
  }));
  await p.route("**/api/auth", (r) =>
    r.fulfill({
      json: {
        id: "test",
        email: "test@example.com",
        expires: Date.now() / 1000 + 3600,
      },
    }),
  );
  await p.route("**/api/v1/portfolio", (r) =>
    r.fulfill({
      json: {
        revision: r.request().method() === "GET" ? 0 : 1,
        completed: true,
        prefs: null,
        holdings,
      },
    }),
  );
  await p.route("**/trade-plans/exchange-rates", (r) =>
    r.fulfill({ json: { data: { USD: "30", date: "2026-12-17" } } }),
  );
  await p.route("**/trade-plans/quote?*", (r) => {
    const market = new URL(r.request().url()).searchParams.get("market");
    return prices[market]
      ? r.fulfill({
          json: {
            data: {
              price: prices[market],
              previous: prices[market] / 2,
              time: Date.now(),
              name: market,
              source: "test",
            },
          },
        })
      : r.fulfill({ status: 503 });
  });
  await p.route("**/assets/*/daily-close", (route) => {
    const url = decodeURIComponent(route.request().url());
    if (!prices.CRYPTO && url.includes("CRYPTO:CRYPTO:ABC"))
      return route.fulfill({ status: 503 });
    return route.fulfill({
      json: {
        data: [
          { date: "2026-12-10", price: "10" },
          { date: "2026-12-11", price: "20" },
        ],
      },
    });
  });
  await p.goto("http://127.0.0.1:5186/?portfolio");
  const total = p.locator(".summary strong");
  await expect(total).toHaveText("NT$1,000");
  await expect(p.locator(".summary")).toContainText("+NT$500");
  await expect(p.locator(".summary")).toContainText("+NT$695");
  const chart = p.getByRole("img", { name: "近 90 天回算市值走勢" });
  await expect(chart).toBeVisible();
  await expect(chart).toContainText("12/10");
  await expect(chart).toContainText("12/11");
  await expect(chart.locator("path[stroke-width]")).toHaveAttribute(
    "d",
    /^M54 .+L336 /,
  );
  prices.CRYPTO = null;
  await p.getByRole("button", { name: "更新報價" }).click();
  await expect(total).toHaveText("—");
  await expect(p.locator(".summary")).not.toContainText("≈");
  await expect(p.locator(".holding").nth(1)).toContainText("無報價");
  await expect(p.getByText(/歷史收盤價不足/)).toBeVisible();
  await p.locator("main > nav").getByRole("button", { name: /台股/ }).click();
  await expect(total).toHaveText("NT$100");
  await expect(chart).toBeVisible();
  await expect(chart).toContainText("20.9");
});

test("signed-in push retries failed registration and disconnects this device", async ({
  page: p,
}) => {
  await mockGoogle(p);
  await p.addInitScript(() => {
    let sub = null;
    const manager = {
      getSubscription: async () => sub,
      subscribe: async () =>
        (sub = {
          endpoint: "https://fcm.googleapis.com/fcm/send/mock",
          toJSON() {
            return {
              endpoint: this.endpoint,
              keys: { auth: "mock", p256dh: "mock" },
            };
          },
          unsubscribe: async () => {
            sub = null;
            return true;
          },
        }),
    };
    const registration = { pushManager: manager };
    Object.defineProperty(navigator, "serviceWorker", {
      value: {
        register: async () => registration,
        ready: Promise.resolve(registration),
        getRegistration: async () => registration,
      },
    });
    Object.defineProperty(window, "Notification", {
      value: {
        permission: "granted",
        requestPermission: async () => "granted",
      },
    });
  });
  const calls = [];
  await p.route("**/api/v1/push", (route) => {
    const method = route.request().method();
    if (method === "GET")
      return route.fulfill({
        json: {
          publicKey: "test",
          events: [
            {
              symbol: "XYZ",
              side: "target",
              level: "125",
              currency: "USD",
              time: Date.now(),
            },
          ],
        },
      });
    calls.push(method);
    if (method === "POST") return route.fulfill({ json: { status: "sent" } });
    return route.fulfill({
      status: calls.length === 1 ? 503 : 200,
      json: { ok: true },
    });
  });
  await p.goto("http://127.0.0.1:5186/?welcome");
  const click = (name) =>
    p.getByText(name, { exact: true }).click({ timeout: 5000 });
  await click("使用 Google 登入");
  await click("下一步");
  await click("允許推播");
  await expect(p.locator(".push-guide")).toContainText("設定未完成");
  await click("允許推播");
  await expect(p.locator(".push-guide")).toContainText("已開啟推播");
  await click("關閉此裝置推播");
  await expect(p.locator(".push-guide")).not.toContainText("已開啟推播");
  expect(calls).toEqual(["PUT", "PUT", "DELETE"]);
  await click("進入持倉首頁");
  await p.getByRole("button", { name: "通知中心" }).click();
  await expect(p.locator(".notice")).toContainText("XYZ 停利通知已觸發");
  await click("返回");
  await p.getByRole("button", { name: "設定", exact: true }).click();
  await click("發送測試推播");
  await expect(p.getByText(/請先在上方開啟/)).toBeVisible();
  await click("允許推播");
  await expect(p.locator(".push-guide")).toContainText("已開啟推播");
  await click("發送測試推播");
  await expect(p.getByText(/推播服務已接受/)).toBeVisible();
  expect(calls.slice(3)).toEqual(["PUT", "POST"]);
});

test("version check defers updates while editing and reloads only on request", async ({
  page: p,
}) => {
  let { version } = await (
    await p.request.get("http://127.0.0.1:5186/version.json")
  ).json();
  await p.route("**/version.json", (r) => r.fulfill({ json: { version } }));
  await p.goto("http://127.0.0.1:5186/?demo");
  const click = (name) => p.getByRole("button", { name, exact: true }).click();
  await click("新增持倉");
  await p.getByLabel("代號").fill("VOO");
  await expect(p.locator(".update-prompt")).toHaveCount(0);
  version = "999.0.0";
  const resume = () =>
    p.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  const checked = p.waitForResponse("**/version.json");
  await resume();
  await checked;
  await expect(p.locator(".update-prompt")).toHaveCount(0);
  await expect(p.getByLabel("代號")).toHaveValue("VOO");
  await click("關閉");
  await expect(p.locator(".update-prompt")).toContainText("RiskLens 有新版本");
  await click("稍後更新");
  await expect(p.locator(".update-prompt")).toHaveCount(0);
  await resume();
  await expect(p.locator(".update-prompt")).toContainText(
    "更新後即可使用最新功能。",
  );
  await Promise.all([p.waitForEvent("load"), click("立即更新")]);
  await expect(p.locator(".summary")).toBeVisible();
});

test("resume, live push, editing and inbox sync preserve quotes", async ({
  page: p,
}) => {
  await p.clock.install();
  let revision = 1,
    unread = false,
    quotes = 0,
    history = 0,
    checks = 0;
  const event = {
    id: "evt",
    symbol: "VOO",
    currency: "USD",
    side: "stop",
    observed: "489.25",
    level: "490",
    time: Date.now(),
  };
  await p.route("**/api/auth", (r) =>
    r.fulfill({
      json: {
        id: "sync",
        email: "sync@example.com",
        expires: Date.now() / 1000 + 3600,
      },
    }),
  );
  await p.route("**/api/v1/portfolio", (r) => {
    if (r.request().method() === "PUT")
      return r.fulfill({ json: { revision: ++revision } });
    const known = r.request().headers()["x-risklens-revision"];
    if (known) checks++;
    const summary = { revision, unread };
    return r.fulfill({
      json:
        known === String(revision)
          ? summary
          : {
              ...summary,
              completed: true,
              prefs: null,
              holdings: [
                {
                  m: 1,
                  id: "VOO",
                  price: "500",
                  risk: "",
                  ratio: "3",
                  rules: {
                    停損: { price: "490", on: !unread, triggered: unread },
                    停利: { price: "", on: false },
                  },
                  entries: [
                    { side: "初始", quantity: "1", price: "500", date: "" },
                  ],
                },
              ],
            },
    });
  });
  await p.route("**/trade-plans/quote?*", (r) => {
    quotes++;
    return r.fulfill({
      json: {
        data: { price: 501, previous: 500, name: "VOO", time: Date.now() },
      },
    });
  });
  await p.route("**/assets/*/daily-close", (r) => {
    history++;
    return r.fulfill({
      json: { data: [{ date: "2026-12-01", price: "501" }] },
    });
  });
  await p.route("**/trade-plans/exchange-rates", (r) =>
    r.fulfill({ json: { data: { USD: "31" } } }),
  );
  await p.route("**/api/v1/push", (r) => {
    if (r.request().method() === "PATCH") {
      expect(r.request().postDataJSON().ids).toEqual(["evt"]);
      unread = false;
      return r.fulfill({ json: { ok: true } });
    }
    return r.fulfill({
      json: { events: [{ ...event, readAt: unread ? null : 1 }] },
    });
  });
  await p.goto("http://127.0.0.1:5186/?portfolio");
  const toggle = p.getByRole("switch", { name: "VOO停損" });
  const bell = p.getByRole("button", { name: "通知中心" });
  await expect(toggle).toBeChecked();
  await expect.poll(() => history).toBe(1);
  const resume = () =>
    p.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await resume();
  await expect.poll(() => checks).toBe(1);
  await p.getByRole("button", { name: "編輯", exact: true }).first().click();
  revision++;
  unread = true;
  await resume();
  await expect(p.getByRole("dialog")).toBeVisible();
  expect(checks).toBe(1);
  await p.getByRole("button", { name: "關閉", exact: true }).click();
  await expect(toggle).not.toBeChecked();
  await expect(bell).toHaveClass(/dot/);
  unread = false;
  await resume();
  await expect(bell).not.toHaveClass(/dot/);
  unread = true;
  await p.evaluate(() =>
    navigator.serviceWorker.dispatchEvent(
      new MessageEvent("message", { data: { type: "risklens-push" } }),
    ),
  );
  await expect(bell).toHaveClass(/dot/);
  await bell.click();
  await expect.poll(() => unread).toBe(false);
  await p.getByText("返回", { exact: true }).click();
  await expect(bell).not.toHaveClass(/dot/);
  expect(quotes).toBe(1);
  expect(history).toBe(1);
  const before = checks;
  await p.evaluate(() =>
    Object.defineProperty(document, "hidden", {
      value: true,
      configurable: true,
    }),
  );
  await p.clock.fastForward(300000);
  await p.evaluate(() => {
    delete document.hidden;
  });
  await p.clock.fastForward(300000);
  await expect.poll(() => checks).toBe(before + 1);
  expect(quotes).toBe(1);
  expect(history).toBe(1);
  await p.goto("http://127.0.0.1:5186/?inbox=evt");
  await expect(p.locator(".inbox.detail")).toContainText("觸發價 US$489.25");
  await expect(p.locator(".inbox.detail")).toContainText("停損點 US$490");
});
test("individual news subscriptions", async ({ page: p }) => {
  await p.setViewportSize({ width: 390, height: 844 });
  await p.route("**/asset-catalog?market=TW", (route) =>
    route.fulfill({
      json: {
        data: {
          assets: [
            { symbol: "24540", name: "Other" },
            { symbol: "2454", name: "聯發科" },
          ],
        },
      },
    }),
  );
  await p.goto("http://127.0.0.1:5186/?demo");
  const click = (name) => p.getByRole("button", { name, exact: true }).click();
  await click("通知中心");
  await click("個股訂閱");
  await p.screenshot({ path: "screenshots/subscriptions.png", fullPage: true });
  await click("台股");
  await p.getByRole("searchbox").fill("2454");
  const first = p.locator(".subscriptions section button").first();
  await expect(first).toHaveAttribute("aria-label", "2454");
  await first.click();
  const notice = p.locator(".subscriptions [role=status]");
  await expect(notice).toHaveText("2454已訂閱");
  await expect(p.getByRole("button", { name: "完成" })).toHaveCount(0);
  await click("返回");
  await click("個股訂閱");
  const other = p.getByRole("switch", { name: "2454", exact: true });
  await expect(other).toBeChecked();
  await other.click();
  await expect(notice).toHaveText("2454關閉訂閱");
  await expect(other).toHaveCount(0);
  const held = p.getByRole("switch", { name: "2330", exact: true });
  await held.click();
  await expect(notice).toHaveText("2330關閉訂閱");
  await expect(notice).toBeEmpty();
  await expect(held).not.toBeChecked();
});

test("news push opens its own snapshot and hides positions for watch-only symbols", async ({
  page: p,
}) => {
  await p.setViewportSize({ width: 320, height: 740 });
  const time = Date.now();
  await p.route("**/api/auth", (r) =>
    r.fulfill({
      json: {
        id: "news",
        email: "news@example.com",
        expires: time / 1000 + 3600,
      },
    }),
  );
  await p.route("**/api/v1/portfolio", (r) =>
    r.fulfill({
      json: {
        revision: 1,
        completed: true,
        prefs: null,
        holdings: [],
        unread: true,
      },
    }),
  );
  await p.route("**/api/v1/push", (r) =>
    r.fulfill({
      json: {
        events: [],
        digests: [
          { id: "abc", market: 3, time, preview: "公告" },
          { id: "def", market: 1, time: time - 172800000, preview: "Earlier" },
        ],
      },
    }),
  );
  await p.route("**/api/v1/push?digest=abc", (r) =>
    r.fulfill({
      json: [
        {
          id: "0050",
          name: "元大台灣50",
          articles: [
            {
              indexRelated: true,
              originalLanguage: "en",
              language: "zh",
              title: "公告",
              published: time,
              source: "報社",
              url: "https://news.google.com/rss/articles/example",
              tone: 0,
              summary: "公司發布公告。",
            },
            {
              title: "English headline",
              language: "eng",
              source: "Example",
              published: time,
            },
          ],
          position: {
            q: "20",
            cost: "300",
            price: 600,
            stop: "500",
            target: null,
          },
        },
        { id: "2454", name: "聯發科", articles: [], unavailable: true },
        { id: "2317", name: "鴻海", articles: [] },
      ],
    }),
  );
  await p.goto("http://127.0.0.1:5186/?inbox=abc");
  await expect(p.locator(".detail dl")).toHaveCount(1);
  await expect(p.locator(".detail dl")).toContainText("+20.00%");
  await expect(p.locator(".detail article")).toContainText("公司發布公告。");
  await expect(p.getByText("指數相關", { exact: true })).toBeVisible();
  await expect(p.locator(".detail article")).toContainText("AI 摘要");
  await expect(p.getByText("English headline")).toHaveCount(0);
  await expect(p.getByRole("link", { name: "英文原文 ↗" })).toBeVisible();
  await expect(
    p.locator(".detail section").filter({ hasText: "2454" }),
  ).toContainText("整理當下無法取得新聞");
  await expect(
    p.locator(".detail section").filter({ hasText: "2317" }),
  ).toContainText("近 24 小時查無相關新聞");
  await expect(p.locator(".detail nav button")).toHaveCount(1);
  await expect(p.locator(".detail a")).toHaveAttribute(
    "href",
    "https://news.google.com/rss/articles/example",
  );
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );
});

test("manual news refresh shows source and delivery status", async ({
  page: p,
}) => {
  await p.setViewportSize({ width: 320, height: 750 });
  await p.route("**/api/auth", (r) =>
    r.fulfill({
      json: {
        id: "manual",
        email: "manual@example.com",
        expires: Date.now() / 1000 + 3600,
      },
    }),
  );
  await p.route("**/api/v1/portfolio", (r) =>
    r.fulfill({
      json: {
        revision:
          r.request().method() === "PUT"
            ? r.request().postDataJSON().revision + 1
            : 1,
        completed: true,
        prefs: null,
        holdings: [],
        unread: false,
      },
    }),
  );
  let count = 0;
  await p.route("**/api/v1/push?news", (r) =>
    r.fulfill({
      json: [
        { status: "unconfigured" },
        {
          status: "complete",
          saved: 1,
          sent: 1,
          missing: [],
          empty: [],
          failed: [],
          details: [{ market: 3, id: "2330", states: ["empty"] }],
        },
        {
          status: "complete",
          saved: 0,
          sent: 0,
          missing: [],
          failed: [],
          empty: [],
          feedLimited: true,
        },
        {
          status: "complete",
          saved: 1,
          sent: 1,
          missing: [],
          failed: [],
          empty: [],
          aiLimited: true,
          details: [{ market: 3, id: "2330", states: ["unavailable"] }],
        },
        {
          status: "complete",
          saved: 0,
          sent: 0,
          failed: [3],
          empty: [],
          missing: [],
          details: [
            { market: 3, id: "2330", states: ["unavailable"] },
            { market: 3, id: "2317", states: ["empty"] },
          ],
        },
        {
          status: "complete",
          networkError: true,
          saved: 0,
          sent: 0,
          empty: [],
          failed: [1],
          missing: [],
          retryAfterMs: 300000,
        },
        { status: "cooldown", retryAfterMs: 300000 },
      ][count++],
    }),
  );
  await p.goto("http://127.0.0.1:5186/?portfolio");
  await p.getByRole("button", { name: "設定", exact: true }).click();
  const refresh = p.getByRole("button", { name: "立即取得新聞" });
  await refresh.click();
  await expect(p.getByText(/尚未設定可用的新聞來源/)).toBeVisible();
  await refresh.click();
  await expect(p.getByText(/已新增 1 則至推播紀錄/)).toBeVisible();
  await expect(p.getByText(/台股近 24 小時查無相關新聞/)).toHaveCount(0);
  await refresh.click();
  await expect(p.getByText(/今日新聞查詢額度已用完/)).toBeVisible();
  await refresh.click();
  await expect(p.getByText(/今日 AI 摘要額度已用完/)).toBeVisible();
  await expect(p.getByText(/台股部分新聞來源或翻譯暫時無法使用/)).toBeVisible();
  await expect(p.getByText(/台股無法取得新聞/)).toHaveCount(0);
  await refresh.click();
  await expect(p.getByText(/台股無法取得新聞/)).toBeVisible();
  await p.clock.install();
  await expect(p.getByText(/2330|2317/)).toHaveCount(0);
  await refresh.click();
  await expect(
    p.getByRole("button", { name: "05:00 後可取得" }),
  ).toBeDisabled();
  await expect(p.getByText(/美股無法取得新聞/)).toBeVisible();
  await p.getByRole("button", { name: "返回", exact: true }).click();
  await p.getByRole("button", { name: "設定", exact: true }).click();
  await expect(p.getByText(/美股無法取得新聞/)).toBeVisible();
  await p.clock.fastForward(61000);
  await expect(
    p.getByRole("button", { name: "03:59 後可取得" }),
  ).toBeDisabled();
  await p.clock.fastForward(239000);
  await expect(refresh).toBeEnabled();
  await refresh.click();
  await expect(p.getByText(/本次查詢已送出/)).toBeVisible();
  await p.clock.fastForward(300000);
  let release;
  const pending = new Promise((resolve) => {
    release = resolve;
  });
  await p.route("**/api/v1/push?news", async (r) => {
    await pending;
    await r.abort().catch(() => {});
  });
  const sent = p.waitForRequest("**/api/v1/push?news");
  await refresh.click();
  await sent;
  await p.clock.fastForward(12000);
  await expect(p.getByRole("button", { name: /取得中… 12s/ })).toBeDisabled();
  await p.clock.fastForward(48000);
  release();
  await expect(p.getByText(/等候新聞回應超過 60 秒/)).toBeVisible();
  await expect(refresh).toBeEnabled();
  await p.getByRole("switch", { name: "個股訊息" }).click();
  await expect(refresh).toHaveCount(0);
});

test("warm notification click switches markets, retries late records and keeps a draft", async ({
  page: p,
}) => {
  const now = Date.now();
  await p.setViewportSize({ width: 390, height: 844 });
  await p.route("**/api/auth", (r) =>
    r.fulfill({
      json: {
        id: "click",
        email: "click@example.com",
        expires: now / 1000 + 3600,
      },
    }),
  );
  await p.route("**/api/v1/portfolio", (r) =>
    r.fulfill({
      json: {
        revision: 1,
        completed: true,
        prefs: null,
        holdings: [],
        unread: false,
      },
    }),
  );
  let calls = 0;
  await p.route("**/api/v1/push", (r) =>
    r.fulfill({
      json: {
        events: [
          {
            id: "stop",
            time: now,
            side: "stop",
            currency: "USD",
            symbol: "VOO",
            level: "100",
          },
        ],
        digests: (++calls === 1 ? [3] : [3, 2, 1]).map((m) => ({
          id: "news" + m,
          market: m,
          time: now,
          batch: "manual-1",
          preview: "新聞",
        })),
      },
    }),
  );
  await p.route("**/api/v1/push?digest=*", (r) =>
    r.fulfill({
      json: [
        { id: r.request().url().split("=").pop(), articles: [], name: "Story" },
      ],
    }),
  );
  await p.goto("http://127.0.0.1:5186/");
  await p.getByText("新增第一筆持倉", { exact: true }).click();
  await p.getByLabel("代號").fill("VOO");
  const click = (id, token) =>
    p.evaluate(
      ({ id, token }) =>
        new Promise((resolve) => {
          const { port1, port2 } = new MessageChannel();
          port1.onmessage = (e) => {
            port1.close();
            resolve(e.data);
          };
          navigator.serviceWorker.dispatchEvent(
            new MessageEvent("message", {
              data: { type: "risklens-open-inbox", id, token },
              ports: [port2],
            }),
          );
        }),
      { id, token },
    );
  expect(await click("news2")).toBe("news2");
  await expect(
    p.locator(".detail h2").filter({ hasText: "news2" }),
  ).toBeVisible();
  await expect(p.locator(".detail nav [aria-pressed=true]")).toHaveText("加密");
  await click("news1");
  await expect(
    p.locator(".detail h2").filter({ hasText: "news1" }),
  ).toBeVisible();
  await expect(p.locator(".detail nav [aria-pressed=true]")).toHaveText("美股");
  await p.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: true,
    });
    navigator.serviceWorker.dispatchEvent(
      new MessageEvent("message", {
        data: { type: "risklens-open-inbox", id: "news2", token: "resume" },
      }),
    );
    Object.defineProperty(navigator.serviceWorker, "controller", {
      configurable: true,
      value: {
        postMessage(data) {
          if (data.type === "risklens-inbox-ready")
            navigator.serviceWorker.dispatchEvent(
              new MessageEvent("message", {
                data: {
                  type: "risklens-open-inbox",
                  id: "news2",
                  token: "resume",
                },
              }),
            );
        },
      },
    });
    delete document.hidden;
    document.dispatchEvent(new Event("visibilitychange"));
    delete navigator.serviceWorker.controller;
  });
  await expect(p.locator(".detail nav [aria-pressed=true]")).toHaveText("加密");
  await expect(p.locator(".detail h2")).toContainText("news2");
  await p.getByText("返回", { exact: true }).click();
  await click("news2", "resume");
  await expect(p.locator(".detail")).toHaveCount(0);
  await click("stop");
  await expect(p.getByRole("heading", { name: /VOO 停損通知/ })).toBeVisible();
  await p.getByText("返回", { exact: true }).click();
  await click("stop");
  await expect(p.getByRole("heading", { name: /VOO 停損通知/ })).toBeVisible();
  await p.getByText("返回", { exact: true }).click();
  await p.getByText("返回", { exact: true }).click();
  await expect(p.getByLabel("代號")).toHaveValue("VOO");
});
