import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { parseFraudLookup, isSafePublicIncidentSummary, safePublicAlias, safePublicPlatformLabel } from "@/lib/fraud/lookup";
import { isSafeEvidenceUrl } from "@/lib/security/externalEvidence";
import { createNewsSchema, updateNewsSchema } from "@/lib/news/validation";
import { isSafeNewsImageUrl, isValidNewsIdentifier, safeNewsLink } from "@/lib/news/publishing";
import { EDITORIAL_GUIDES } from "@/lib/data/editorialGuides";
import { NewsService } from "@/services/newsService";
import { createReferralToken, readReferralToken, validReferralCode, REFERRAL_MAX_AGE_SECONDS } from "@/lib/referrals/attribution";
import type { NewsArticle } from "@/types/database";

const UUID = "11111111-1111-4111-8111-111111111111";

test("fraud checks require full, exact identifiers and separate contact-free public summaries", () => {
  assert.deepEqual(parseFraudLookup("(0712) 345-678"), { kind: "phone", value: "+254712345678" });
  assert.deepEqual(parseFraudLookup("@handle_test"), { kind: "alias", value: "handle_test" });
  for (const invalid of ["0712", "555", "0000000000", "1234567890", "++254712345678", "@ab", "@a%b", "@a_b?", "https://x.test", "0712 345 67x"]) {
    assert.equal(parseFraudLookup(invalid), null, invalid);
  }
  assert.equal(safePublicPlatformLabel("WhatsApp Group +254700000000"), "WhatsApp");
  assert.equal(safePublicPlatformLabel("call me at victim@domain.example"), "Reported platform");
  assert.equal(safePublicAlias("@private.email@domain.com"), undefined);
  assert.equal(safePublicAlias("handle_test"), "handle_test");
  assert.equal(isSafePublicIncidentSummary("Moderation reviewed transaction evidence and confirmed the reported incident."), true);
  for (const unsafe of [
    "Phone +254712345678 was used; evidence was checked privately.",
    "Contact reporter@domain.example for a detailed follow-up.",
    "See https://example.org for evidence of this reported incident.",
    "Unreviewed.",
  ]) assert.equal(isSafePublicIncidentSummary(unsafe), false, unsafe);
});

test("private recall evidence links reject scripts, local networks and embedded credentials", () => {
  assert.equal(isSafeEvidenceUrl("https://drive.google.com/file/d/safe-photo"), true);
  for (const unsafe of [
    "javascript:alert(1)", "data:image/svg+xml;base64,aaa", "http://example.com/evidence",
    "https://user:secret@example.com/photo", "https://localhost/photo", "https://127.0.0.1/photo",
    "https://10.2.3.4/photo", "https://[::1]/photo", "https://evidence.test/photo",
    "https://example.com:8443/photo", "https://example.com\\@evil.com/photo",
  ]) assert.equal(isSafeEvidenceUrl(unsafe), false, unsafe);
});

test("editorial validation rejects privileged fields and unsafe slugs, links and covers", () => {
  const article = { title: "Careful current guide", summary: "A complete public summary.", content: "A detailed, factual guide body with context and caution." };
  assert.equal(createNewsSchema.safeParse(article).success, true);
  assert.equal(createNewsSchema.safeParse({ ...article, is_published: false, broadcastNotification: true }).success, false);
  assert.equal(createNewsSchema.safeParse({ ...article, slug: "override" }).success, false);
  assert.equal(createNewsSchema.safeParse({ ...article, author_id: UUID }).success, false);
  assert.equal(createNewsSchema.safeParse({ ...article, sourceGuideSlug: EDITORIAL_GUIDES[0].slug }).success, true);
  assert.equal(updateNewsSchema.safeParse({}).success, false);
  assert.equal(updateNewsSchema.safeParse({ slug: "untrusted" }).success, false);
  assert.equal(updateNewsSchema.safeParse({ views_count: 999 }).success, false);
  assert.equal(isValidNewsIdentifier(EDITORIAL_GUIDES[0].slug), true);
  for (const bad of ["/admin", "%2fadmin", "valid%2fslug", "a?b", "a#b", "javascript:go", "../news"]) {
    assert.equal(isValidNewsIdentifier(bad), false, bad);
  }
  assert.deepEqual(safeNewsLink("/browse"), { href: "/browse", external: false });
  assert.deepEqual(safeNewsLink("https://www.konami.com/efootball"), { href: "https://www.konami.com/efootball", external: true });
  for (const href of ["//evil.example", "javascript:alert(1)", "data:text/html,hi", "https://name:pass@example.com", "/\\evil.example"]) {
    assert.equal(safeNewsLink(href), null, href);
  }
  assert.equal(isSafeNewsImageUrl("/images/articles/ef27-select-tokens-yamal.jpg"), true);
  for (const href of ["https://evil.example/photo.jpg", "//images.unsplash.com/photo-test", "https://test.supabase.co/storage/v1/object/public/fake.svg", "data:image/svg+xml,hi"]) {
    assert.equal(isSafeNewsImageUrl(href), false, href);
  }
});

function mockNewsClient(articles: NewsArticle[], fail = false) {
  const viewIds: string[] = [];
  const client: any = {
    viewIds,
    from(table: string) {
      assert.equal(table, "news_articles");
      let conditions: [string, unknown][] = [];
      const query: any = {
        select() { return query; },
        eq(field: string, value: unknown) { conditions.push([field, value]); return query; },
        lte(field: string, value: string) { conditions.push([`lte:${field}`, value]); return query; },
        order() { return query; },
        range(start: number, end: number) {
          if (fail) return Promise.resolve({ data: null, error: { code: "DB_DOWN" } });
          return Promise.resolve({ data: match().slice(start, end + 1), error: null });
        },
        maybeSingle() {
          if (fail) return Promise.resolve({ data: null, error: { code: "DB_DOWN" } });
          return Promise.resolve({ data: match()[0] || null, error: null });
        },
      };
      function match() {
        return articles.filter((article) => conditions.every(([field, value]) =>
          field.startsWith("lte:") ? String(article[field.slice(4) as keyof NewsArticle]) <= String(value)
            : article[field as keyof NewsArticle] === value));
      }
      return query;
    },
    rpc(_name: string, args: { p_article_id: string }) {
      viewIds.push(args.p_article_id);
      return Promise.resolve({ error: null });
    },
  };
  return client;
}

test("published news fail closed; draft overrides preserve built-in guides, published overrides follow their new category", async () => {
  const priorUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://project-ref.supabase.co";
  try {
    const guide = EDITORIAL_GUIDES[0];
    const override = { ...guide, id: UUID, title: "Edited guide", category: "scammer_alert" as const, is_published: false };
    const stub = mockNewsClient([override]);
    const service = new NewsService(stub);
    const draftList = await service.getAdminArticles();
    assert.equal(draftList.some((item) => item.id === UUID), true);
    assert.equal(draftList.some((item) => item.id === guide.id), true);
    assert.equal((await service.getArticleBySlug(guide.slug))?.id, guide.id,
      "An unpublished database override must not erase the public built-in guide");
    assert.equal(await service.getArticleBySlug(UUID), null);
    assert.equal((await service.getPublishedArticles("update")).some((item) => item.slug === guide.slug), true);

    override.is_published = true;
    assert.equal((await service.getArticleBySlug(guide.slug))?.id, UUID);
    assert.equal((await service.getPublishedArticles("update")).some((item) => item.slug === guide.slug), false,
      "A changed category must not resurrect the built-in guide in its old category");
    assert.equal((await service.getPublishedArticles("scammer_alert")).filter((item) => item.slug === guide.slug).length, 1);
    await service.recordView(guide.id);
    await service.recordView(UUID);
    assert.deepEqual(stub.viewIds, [UUID]);

    const failed = new NewsService(mockNewsClient([], true));
    await assert.rejects(() => failed.getArticleBySlug(guide.slug), /database is unavailable/i);
    await assert.rejects(() => failed.getPublishedArticles(), /database is unavailable/i);
  } finally {
    if (priorUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = priorUrl;
  }
});

test("referral tokens are signed and time-limited; database credit stays server-only and email-verified", () => {
  const prior = process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "sb_secret_local_test_not_a_real_key";
  try {
    const now = Date.now();
    const referral = { inviterId: UUID, invitationId: null, capturedAt: now };
    const token = createReferralToken(referral);
    assert.deepEqual(readReferralToken(token, now), referral);
    assert.equal(readReferralToken(`${token}wrong`, now), null);
    assert.equal(readReferralToken(token, now + REFERRAL_MAX_AGE_SECONDS * 1000 + 1), null);
    assert.equal(validReferralCode("inv_01234567890123456789012345678901"), true);
    assert.equal(validReferralCode("https://evil.example/"), false);
  } finally {
    if (prior === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = prior;
  }
  const sql = fs.readFileSync(path.join(process.cwd(), "supabase/migrations/20261201120500_verified_referral_attribution.sql"), "utf8");
  assert.match(sql, /v_user\.email_confirmed_at IS NULL/);
  assert.match(sql, /auth\.role\(\).*service_role/);
  assert.match(sql, /CREATE UNIQUE INDEX IF NOT EXISTS user_invitations_one_join_per_user_idx/);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.record_verified_referral/);
});
