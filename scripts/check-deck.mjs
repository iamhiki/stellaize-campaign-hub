// 발표자료(12/1)의 주장을 실제 서버에 하나씩 확인한다. 파일 저장 모드(Supabase 없이)로 켠 허브에 대고 돌린다.
//   SUPABASE_URL= SUPABASE_SECRET_KEY= STAFF_JOIN_CODE=check DEV_JOIN_CODE=checkdev npm run dev -- -p 3100
//   HUB=http://localhost:3100 node scripts/check-deck.mjs
// data/hub.json 을 고치므로 먼저 백업해 두고, 끝나면 되돌린다.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";

const HUB = process.env.HUB ?? "http://localhost:3100";
const CODE = process.env.STAFF_CODE ?? "check";
const ok = (slide, what) => console.log(`✓ [${slide}] ${what}`);

function client() {
  let cookie = "";
  return async (path, { json, raw, method } = {}) => {
    const res = await fetch(HUB + path, {
      method: method ?? (json || raw ? "POST" : "GET"),
      headers: { Origin: HUB, ...(cookie ? { Cookie: cookie } : {}), ...(json ? { "Content-Type": "application/json" } : {}) },
      body: json ? JSON.stringify(json) : raw,
      redirect: "manual",
    });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    const type = res.headers.get("content-type") ?? "";
    const data = type.includes("json") ? await res.json() : new Uint8Array(await res.arrayBuffer());
    return { status: res.status, data, headers: res.headers };
  };
}
const anon = client();
const owner = client(); // 김지은: glowfit 담당자 (lib/demo.ts)
const other = client(); // 담당자 아님
const creator = client();
const ENTRY = "glowfit-뷰티로그 하린";
const STEPS = ["부킹 요청", "부킹 완료", "정산 서류 수급", "기획안 수급", "기획안 컨펌", "가편안 수급", "가편안 컨펌", "수정본 수급", "수정본 컨펌", "업로드", "리포트 작성"];
const WAITS = ["us", "creator", "creator", "creator", "advertiser", "creator", "advertiser", "creator", "advertiser", "creator", "us"];
const entryOf = (snap) => snap.campaigns.find((c) => c.id === "glowfit").entries.find((e) => e.id === ENTRY);
const nextWait = (e) => WAITS[e.done.findIndex((d) => !d)];

// accounts
const t = Date.now();
assert.equal((await owner("/api/auth/signup", { json: { name: "김지은", email: `own${t}@test.local`, password: "password12", code: CODE } })).status, 200);
assert.equal((await other("/api/auth/signup", { json: { name: "나다른", email: `oth${t}@test.local`, password: "password12", code: CODE } })).status, 200);

// S3: checking a step moves the turn
await owner("/api/campaigns", { json: { op: "toggleStep", campaignId: "glowfit", entryId: ENTRY, step: 2, on: true } });
let e = entryOf((await owner("/api/campaigns")).data);
assert.equal(nextWait(e), "creator");
ok("3", "단계를 체크하면 다음 차례가 계산된다 (정산 서류 → 기획안 수급, 크리에이터 차례)");

// S4: creator joins by invite only and sees only their own row
const inv = (await owner("/api/campaigns", { json: { op: "invite", campaignId: "glowfit", entryId: ENTRY, token: "" } })).data;
const token = entryOf(inv).invite;
assert.ok(token);
assert.equal((await creator("/api/auth/signup", { json: { name: "정하린", email: `cr${t}@test.local`, password: "password12", invite: token } })).status, 200);
const mine = (await creator("/api/creator")).data;
assert.equal(mine.items.length, 1);
const dump = JSON.stringify(mine);
assert.ok(!dump.includes("데일리민지") && !dump.includes("owners"), "다른 크리에이터나 담당자 목록이 보이면 안 된다");
assert.equal((await creator("/api/campaigns")).status, 403);
ok("4", "크리에이터는 초대로 들어오고 자기 줄만 본다 (담당자 화면 403)");

// S4·S6: hand in a file, then text, then a link
const bytes = new TextEncoder().encode("%PDF-1.7 기획안 견본");
const tk = (await creator("/api/uploads", { json: { purpose: "sub", entryId: ENTRY, step: 3, name: "기획안.pdf", size: bytes.length } })).data;
assert.ok(tk.put, JSON.stringify(tk));
const putPath = tk.put.url.replace(/^https?:\/\/[^/]+/, "");
assert.equal((await creator(putPath, { raw: bytes, method: "PUT" })).status, 200);
assert.equal((await creator("/api/creator", { json: { entryId: ENTRY, step: 3, file: { key: tk.key, token: tk.token, name: "기획안.pdf", size: bytes.length }, note: "" } })).status, 200);
assert.equal((await creator("/api/creator", { json: { entryId: ENTRY, step: 5, text: "가편안 대신 글로 냅니다" } })).status, 200);
assert.equal((await creator("/api/creator", { json: { entryId: ENTRY, step: 7, url: "https://drive.google.com/x" } })).status, 200);
assert.equal((await creator("/api/creator", { json: { entryId: ENTRY, step: 7, url: "javascript:alert(1)" } })).status, 400);
ok("4", "크리에이터가 파일, 글, 링크로 제출한다 (javascript: 링크는 거절)");

let snap = (await owner("/api/campaigns")).data;
e = entryOf(snap);
assert.ok(e.done[3]);
assert.equal(STEPS[e.done.findIndex((d) => !d)], "기획안 컨펌");
assert.equal(nextWait(e), "advertiser");
ok("6", "제출하면 담당자 화면에서 기획안 수급이 체크되고 광고주 차례가 된다");

// S4: advertiser link, 7 days, one file, no login
const sub = snap.submissions.find((s) => s.entryId === ENTRY && s.step === 3);
const share = (await owner("/api/share", { json: { subId: sub.id } })).data;
assert.ok(share.link);
const days = (Date.parse(share.until) - Date.now()) / 86_400_000;
assert.ok(days > 6.9 && days <= 7, `7일이어야 한다: ${days}`);
const got = await anon(share.link.replace(/^https?:\/\/[^/]+/, ""));
assert.equal(got.status, 200);
assert.deepEqual(Array.from(got.data), Array.from(bytes));
assert.equal((await anon("/api/share?t=wrong")).status, 404);
assert.equal((await anon(`/api/files?sub=${sub.id}`)).status, 401);
ok("4", "광고주는 로그인 없이 링크로 그 파일 하나만 받는다 (7일, 틀린 링크 404, 다른 경로 401)");

// the link stops after 7 days
const db = JSON.parse(readFileSync("data/hub.json", "utf8"));
for (const v of Object.values(db.shares)) v.exp = Date.now() - 1;
writeFileSync("data/hub.json", JSON.stringify(db));
assert.equal((await anon(share.link.replace(/^https?:\/\/[^/]+/, ""))).status, 404);
ok("4", "7일이 지난 링크는 열리지 않는다");

// 대외비: only the campaign's 담당자
await owner("/api/campaigns", { json: { op: "setConfidential", id: "glowfit", on: true } });
assert.ok(!(await other("/api/campaigns")).data.campaigns.some((c) => c.id === "glowfit"));
assert.equal((await other("/api/share", { json: { subId: sub.id } })).status, 404);
assert.equal((await other(`/api/files?sub=${sub.id}`)).status, 404);
await owner("/api/campaigns", { json: { op: "setConfidential", id: "glowfit", on: false } });
ok("4", "대외비 캠페인은 담당자가 아니면 목록, 파일, 광고주 링크 모두 막힌다");

// S5: documents after consent, private, deletable
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const form = () => {
  const f = new FormData();
  f.set("legalName", "정하린");
  f.set("phone", "010-1234-5678");
  f.set("address", "경기도 성남시 분당구 판교역로 166");
  return f;
};
let f = form();
f.set("idDoc", new Blob([png]), "id.png");
assert.equal((await creator("/api/creator/profile", { raw: f })).status, 400);
f = form();
f.set("consent", "yes");
f.set("idDoc", new Blob([png]), "id.png");
assert.equal((await creator("/api/creator/profile", { raw: f })).status, 200);
const me = (await creator("/api/me")).data.me;
assert.equal((await creator("/api/files?kind=idDoc")).status, 200);
assert.equal((await anon(`/api/files?user=${me.id}&kind=idDoc`)).status, 401);
assert.equal((await owner(`/api/files?user=${me.id}&kind=idDoc`)).status, 200);
assert.equal((await creator("/api/creator/profile", { method: "DELETE" })).status, 200);
assert.equal((await owner(`/api/files?user=${me.id}&kind=idDoc`)).status, 404);
ok("5", "서류는 동의해야 올라가고, 본인과 담당자만 받고, 내 정보 삭제로 바로 지워진다");

// S5: the contract app gets four values only
const contract = readFileSync("lib/contract.ts", "utf8");
const keys = [...contract.matchAll(/(?:\{|, )\s*(\w+):/g)].map((m) => m[1]).filter((k) => k !== "from");
assert.deepEqual([...new Set([...keys, ...[...contract.matchAll(/q\.set\("(\w+)"/g)].map((m) => m[1])])].sort(), ["advertiser", "campaign", "creator", "upload"]);
ok("5", "계약서 앱에 넘기는 값은 캠페인명, 광고주, 업로드 날짜, 크리에이터명 네 가지뿐");

// S7: home screen app and push
const mf = await anon("/manifest.webmanifest");
assert.equal(mf.status, 200);
assert.equal(mf.data.display, "standalone"); // served as application/manifest+json, already parsed
const sw = await anon("/sw.js");
assert.ok(new TextDecoder().decode(sw.data).includes("push"));
assert.equal((await anon("/api/push", { json: {} })).status, 401);
ok("7", "홈 화면에 추가하면 앱처럼 열리고(manifest), 푸시를 받는 서비스 워커가 있다");

console.log("\n모두 통과");
