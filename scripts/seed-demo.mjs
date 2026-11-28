// 발표 영상용 예시를 허브에 채운다: 예시 크리에이터 계정 연결, 정산 서류(견본), 제출물(파일·글·링크), 크리에이터 메시지,
// 광고주 링크 1개. 화면과 같은 API로 넣으므로 권한·검사도 그대로 거친다. 이미 연결된 줄은 건너뛴다.
//   HUB=https://stellaize-campaign-hub.vercel.app STAFF=staff@test.local PASS=... node scripts/seed-demo.mjs
// 새 크리에이터 계정은 demoN@test.local, 비밀번호는 PASS 와 같다 (scripts/test-accounts.mjs delete 로 지워진다).
import { readFileSync } from "node:fs";

const HUB = process.env.HUB ?? "http://localhost:3000";
const PASS = process.env.PASS;
if (!PASS) throw new Error("PASS 가 필요합니다 (담당자 테스트 계정 비밀번호)");

function client() {
  let cookie = "";
  return async (path, { json, form, raw, headers, method } = {}) => {
    const res = await fetch(HUB + path, {
      method: method ?? (json || form ? "POST" : "GET"),
      headers: { Origin: HUB, ...(cookie ? { Cookie: cookie } : {}), ...(json ? { "Content-Type": "application/json" } : {}), ...headers },
      body: json ? JSON.stringify(json) : (form ?? raw),
    });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    const data = (res.headers.get("content-type") ?? "").includes("json") ? await res.json() : null;
    if (!res.ok) throw new Error(`${path} ${res.status} ${JSON.stringify(data)}`);
    return data;
  };
}

const staff = client();
await staff("/api/auth/login", { json: { email: process.env.STAFF ?? "staff@test.local", password: PASS } });
const find = (snap, id) => snap.campaigns.flatMap((c) => c.entries.map((e) => ({ c, e }))).find((x) => x.e.id === id);

// 크리에이터 계정: 이미 연결된 줄은 그대로 두고, 나머지는 초대 링크로 가입시킨다.
const PEOPLE = ["glowfit-오늘의서연", "glowfit-뷰티로그 하린", "glowfit-피부결 연구소", "glowfit-지수의 화장대", "glowfit-무드메이크업", "glowfit-소담뷰티", "glowfit-윤슬로그", "hankki-한끼연구소"];
const as = {};
let n = 1;
for (const id of PEOPLE) {
  const { c, e } = find(await staff("/api/campaigns"), id);
  const email = `demo${n++}@test.local`;
  const cr = client();
  if (e.creatorId) {
    await cr("/api/auth/login", { json: { email, password: PASS } }).catch(() => null);
    as[id] = cr;
    continue;
  }
  const inv = find(await staff("/api/campaigns", { json: { op: "invite", campaignId: c.id, entryId: id, token: "" } }), id).e.invite;
  await cr("/api/auth/signup", { json: { name: e.name, email, password: PASS, invite: inv } });
  as[id] = cr;
  console.log("연결", e.name, email);
}

// 정산 서류 (견본): 한 번에 파일 하나씩 (서버가 요청 하나를 4.5MB로 막는다)
const DOCS = { "glowfit-뷰티로그 하린": "주민등록증", "glowfit-피부결 연구소": "사업자등록증", "glowfit-지수의 화장대": "주민등록증", "glowfit-무드메이크업": "사업자등록증", "glowfit-소담뷰티": "주민등록증", "glowfit-윤슬로그": "주민등록증" };
const LEGAL = { "glowfit-뷰티로그 하린": "정하린", "glowfit-피부결 연구소": "이도현", "glowfit-지수의 화장대": "최지수", "glowfit-무드메이크업": "한유나", "glowfit-소담뷰티": "오소담", "glowfit-윤슬로그": "윤슬기" };
for (const [id, idDoc] of Object.entries(DOCS)) {
  const who = id.split("-").slice(1).join("-");
  for (const [field, file] of [["idDoc", idDoc], ["bankCopy", "통장사본"]]) {
    const f = new FormData();
    f.set("legalName", LEGAL[id]);
    f.set("phone", "010-0000-0000");
    f.set("address", "서울특별시 성동구 왕십리로 115 (견본 주소)");
    f.set("consent", "yes");
    f.set(field, new Blob([readFileSync(`samples/${who}/${file}.png`)], { type: "image/png" }), `${file}.png`);
    await as[id]("/api/creator/profile", { form: f });
  }
  console.log("서류", who);
}

// 제출물: 파일, 글, 링크
async function handIn(id, step, how) {
  if (how.file) {
    const bytes = readFileSync(how.file);
    const name = how.file.split("/").pop();
    const t = await as[id]("/api/uploads", { json: { purpose: "sub", entryId: id, step, name, size: bytes.length } });
    // With Supabase the bytes go straight to storage; without it, to this hub with the creator's login.
    const url = new URL(t.put.url, HUB);
    if (url.origin === new URL(HUB).origin) await as[id](url.pathname + url.search, { method: "PUT", raw: bytes, headers: t.put.headers });
    else {
      const put = await fetch(url, { method: "PUT", headers: t.put.headers, body: bytes });
      if (!put.ok) throw new Error(`upload ${put.status}`);
    }
    return as[id]("/api/creator", { json: { entryId: id, step, file: { key: t.key, token: t.token, name, size: bytes.length }, note: how.note ?? "" } });
  }
  return as[id]("/api/creator", { json: { entryId: id, step, ...how } });
}
const PLAN = 3, DRAFT = 5, UPLOAD = 9;
await handIn("glowfit-피부결 연구소", PLAN, { file: "samples/제출물/기획안_피부결연구소.pdf", note: "성분 분석 위주로 구성했습니다" });
await handIn("glowfit-지수의 화장대", PLAN, { text: "출근 전 30초 루틴으로 찍을게요.\n첫 컷: '선크림 바르고 화장이 안 뜬다고?' 자막\n마지막 컷: 제품 정면 3초 + #광고 #글로우핏" });
await handIn("glowfit-지수의 화장대", DRAFT, { file: "samples/제출물/가편안_지수의화장대.pdf" });
await handIn("glowfit-무드메이크업", PLAN, { url: "https://docs.google.com/document/d/demo-moodmakeup-plan", note: "구글 문서로 정리했어요" });
await handIn("glowfit-무드메이크업", DRAFT, { file: "samples/제출물/가편안_무드메이크업.pdf" });
await handIn("glowfit-소담뷰티", UPLOAD, { url: "https://www.instagram.com/reel/demo-sodambeauty/" });
await handIn("glowfit-윤슬로그", UPLOAD, { url: "https://www.instagram.com/reel/demo-yunseullog/" });
console.log("제출물 7개");

// 크리에이터가 담당자에게 보낸 메시지
for (const [id, text] of [
  ["glowfit-지수의 화장대", "가편안 올렸어요! 확인 부탁드려요 🙏"],
  ["glowfit-뷰티로그 하린", "기획안은 내일 오후까지 드릴게요. 혹시 필수 문구가 더 있을까요?"],
  ["glowfit-무드메이크업", "가편안 피드백 주시면 수정본에 바로 반영할게요!"],
]) await as[id]("/api/chat", { json: { entryId: id, text } });
console.log("메시지 3개");

// 광고주 링크 (7일)
const snap = await staff("/api/campaigns");
const sub = snap.submissions.find((s) => s.entryId === "glowfit-피부결 연구소" && s.step === PLAN && s.file);
console.log("광고주 링크 (7일):", (await staff("/api/share", { json: { subId: sub.id } })).link);
