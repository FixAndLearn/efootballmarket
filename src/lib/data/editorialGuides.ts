import { NewsArticle, NewsCategory } from "@/types/database";
import { isSafeNewsImageUrl } from "@/lib/news/publishing";

export function getCategoryLabel(category: NewsCategory | string) {
  switch (category) {
    case "scammer_alert":
      return {
        label: "Safety & Ban Alerts",
        color: "bg-sx-red-tint border-sx-red-border text-sx-red-text",
      };
    case "escrow_guide":
      return {
        label: "Konami ID & Escrow",
        color: "bg-sx-green-tint border-sx-green-border text-sx-green-text",
      };
    case "efootball_news":
      return {
        label: "eFootball 2027 Meta",
        color: "bg-sx-stone border-sx-border-strong text-sx-ink",
      };
    case "announcement":
      return {
        label: "Esports & Events",
        color: "bg-sx-amber-tint border-sx-amber-border text-sx-amber-text",
      };
    case "update":
      return {
        label: "v6.1 Patch & Drops",
        color: "bg-sx-amber-tint border-sx-amber-border text-sx-amber-text",
      };
    default:
      return {
        label: "eFootball 2027 Guide",
        color: "bg-sx-stone border-sx-border text-sx-ink",
      };
  }
}

const ARTICLE_REAL_PHOTO_BY_SLUG: Record<string, string> = {
  "efootball-2027-black-friday-update-nov-12-campaign-hub-henry-arsenal":
    "/images/articles/ef27-black-friday-campaign-hub.jpg",
  "big-time-thierry-henry-epic-arsenal-fc-pack-review-builds-kenya":
    "/images/articles/ef27-henry-big-time-arsenal.jpg",
  "arsene-wenger-vs-arteta-managers-national-legends-wanyama-guide":
    "/images/articles/ef27-wenger-arsenal-manager.jpg",
  "efootball-2027-v6-season-update-fluid-formation-overload-guide":
    "/images/articles/ef27-fluid-formation-konami.jpg",
  "efootball-v6-1-select-skill-and-select-position-tokens-guide":
    "/images/articles/ef27-select-tokens-yamal.jpg",
  "efootball-2027-dual-link-up-managers-90-proficiency-meta":
    "/images/articles/ef27-klopp-linkup-manager.jpg",
  "efootball-2027-dynamic-volley-and-new-show-time-skills-meta":
    "/images/articles/ef27-dynamic-volley-konami.jpg",
  "efootball-2027-showdown-mode-and-custom-tournaments-guide":
    "/images/articles/ef27-custom-tournament-bracket.jpg",
  "efootball-league-division-1-no-relegation-match-analysis-guide":
    "/images/articles/ef27-match-analysis-konami.jpg",
  "efootball-championship-2027-300k-prize-pool-and-caf-afcon-roadmap":
    "/images/articles/ef27-championship-2027-trophy.jpg",
  "efootball-2027-november-pack-watch-quaresma-ballon-dor-black-friday":
    "/images/articles/ef27-messi-yamal-season-art.jpg",
  "how-to-verify-clean-konami-id-before-releasing-escrow":
    "/images/articles/ef27-konami-security-pin.jpg",
  "efootball-account-scams-and-konami-ban-waves-kenya-2026":
    "/images/articles/ef27-stadium-night-lights.jpg",
};

const CATEGORY_FALLBACK_REAL_PHOTO: Record<string, string> = {
  efootball_news: "/images/articles/ef27-overload-playstyle-konami.jpg",
  escrow_guide: "/images/articles/ef27-konami-security-pin.jpg",
  scammer_alert: "/images/articles/ef27-stadium-night-lights.jpg",
  announcement: "/images/articles/ef27-championship-2027-trophy.jpg",
  update: "/images/articles/ef27-fluid-formation-konami.jpg",
};

/** Choose a safe approved cover or a bundled fallback image. */
export function resolveRealArticlePhoto(
  slug?: string | null,
  category?: string | null,
  currentCoverUrl?: string | null
): string {
  const cleanSlug = (slug || "").trim().toLowerCase();
  if (cleanSlug && ARTICLE_REAL_PHOTO_BY_SLUG[cleanSlug]) {
    if (!currentCoverUrl || currentCoverUrl.startsWith("/images/sx-")) {
      return ARTICLE_REAL_PHOTO_BY_SLUG[cleanSlug];
    }
  }

  if (isSafeNewsImageUrl(currentCoverUrl) && !currentCoverUrl.startsWith("/images/sx-")) {
    return currentCoverUrl;
  }

  return (
    (category && CATEGORY_FALLBACK_REAL_PHOTO[category]) ||
    "/images/articles/ef27-fluid-formation-konami.jpg"
  );
}

// Reviewed against the linked Konami primary sources on 29 November 2026.
// Preserve historical URLs without repeating earlier unverified card statistics.
export const EDITORIAL_GUIDES: NewsArticle[] = [
  {
    id: "update-2026-11-12-black-friday-campaign-henry-arsenal",
    slug: "efootball-2027-black-friday-update-nov-12-campaign-hub-henry-arsenal",
    category: "update",
    title: "Black Friday 2026 in eFootball: Campaign Hub, Thierry Henry & Platinum Ticket",
    summary: "Konami's 12 November–3 December 2026 campaign offers a chance of up to 5,000 Coins via the Platinum Ticket, a Highlight: Arsenal FC login draw and a Thierry Henry stadium element. Dates and rewards are subject to change.",
    content: `## Official Black Friday campaign (checked 29 November 2026)

Konami's [Black Friday campaign notice](https://www.konami.com/efootball/en/topic/promotion/campaign/947/) runs from **12 November 2026, 02:00 UTC** to **3 December 2026, 01:59 UTC** (05:00 EAT on 12 November to 04:59 EAT on 3 December). The event schedule and rewards may change without notice. Check the in-game notices before spending.

## Rewards and eligibility

- The Campaign Hub advances through eligible **PvP or VS AI** matches. Exhibition, Training and Skill Up do not count.
- Silver, Gold and Platinum Tickets provide draws. A Platinum Ticket offers a **chance of up to 5,000 eFootball Coins**, not a guaranteed payout. The official notice does not specify a fixed number of tickets or each draw's odds.
- Log in during the campaign for **one Highlight: Arsenal FC Chance Deal**. The cumulative login bonus lists **2 Random Skill Tokens, 2 Random Position Tokens, 110,000 GP and 60,000 Exp.** Bonuses refresh at 02:00 UTC (05:00 EAT).
- The official notice says Thierry Henry appears on a new Legend Player Card and receives a special Stadium Element. It does not confirm a particular pack price, card rating or manager statistics.

## Event dates in East Africa Time

- **London Clubs (VS AI):** 12 November 05:00 EAT – 3 December 04:59 EAT.
- **Team Effort:** 19 November 05:00 EAT – 3 December 04:59 EAT. Cards used in a winning match cannot be selected in later matches of that event.
- **English Clubs (PvP):** 26 November 05:00 EAT – 3 December 04:59 EAT.
- New objectives were scheduled for 19 and 26 November at 05:00 EAT.

A screenshot does not prove ownership of a card or future access to an account. [Konami's terms](https://legal.konami.com/games/efootball/terms/tou/202607/en-us.html) prohibit selling or transferring account access and virtual goods except as expressly permitted. A marketplace check cannot authorize a transfer or prevent a Konami restriction. Any marketplace protection applies only to eligible orders paid through checkout on a published listing, under the [current escrow terms](/escrow-guarantee).`,
    author_name: "eFootballMarket Patch Desk",
    cover_image_url: "/images/articles/ef27-black-friday-campaign-hub.jpg",
    is_pinned: true,
    is_published: true,
    views_count: 0,
    created_at: "2026-11-12T10:00:00.000Z",
    updated_at: "2026-11-29T00:00:00.000Z",
  },
  {
    id: "review-big-time-henry-epic-arsenal-fc-pack-2026-11",
    slug: "big-time-thierry-henry-epic-arsenal-fc-pack-review-builds-kenya",
    category: "efootball_news",
    title: "Thierry Henry's 2026 eFootball Appearance: What Konami Confirmed",
    summary: "The official Black Friday notice confirms a new Thierry Henry Legend Player Card and Stadium Element, but not the OVR, box price, card skills or progression builds previously claimed on this page.",
    content: `## What the official notice actually says

Konami's [12 November Black Friday notice](https://www.konami.com/efootball/en/topic/promotion/campaign/947/) announces Thierry Henry on a new Legend Player Card and a celebratory Stadium Element. It does **not** establish a Big Time card type, a 250-player box, a 105 maximum rating, fixed drawing costs, individual skills, booster combinations or a community tier rating. Earlier versions of this guide asserted those figures without an adequate source; we have removed them. Keep the old URL for existing links, not as a pack-price promise.

## Compare in the game, not from a listing screenshot

1. Open the current in-game player list to check card type, position, skills, individual draw odds and campaign end date. Do not infer them from an old promo image.
2. For any squad you already control, inspect the actual card and level in My Team. A screenshot supplied by someone else is not proof of ownership or present access.
3. Treat seller asking prices as asking prices, not verified completed sales or a fair-value estimate. Our [Black Friday campaign guide](/news/efootball-2027-black-friday-update-nov-12-campaign-hub-henry-arsenal) covers only rewards confirmed by Konami.

**Account risk:** [Konami's terms](https://legal.konami.com/games/efootball/terms/tou/202607/en-us.html) prohibit selling or transferring access or virtual goods except as expressly permitted. Do not share passwords or one-time codes; marketplace checks cannot override those terms.`,
    author_name: "eFootballMarket Editorial Team",
    cover_image_url: "/images/articles/ef27-henry-big-time-arsenal.jpg",
    is_pinned: false,
    is_published: true,
    views_count: 0,
    created_at: "2026-11-13T09:00:00.000Z",
    updated_at: "2026-11-29T00:00:00.000Z",
  },
  {
    id: "guide-wenger-arteta-managers-national-legends-wanyama-2026-11",
    slug: "arsene-wenger-vs-arteta-managers-national-legends-wanyama-guide",
    category: "efootball_news",
    title: "Arsenal Managers and Victor Wanyama: A Source-Checked Buying Checklist",
    summary: "Konami confirms dual Link-up Play managers in v6.0 and lists a Kenya Victor Wanyama National Legends Starter Set. Check current pack, price and platform eligibility in-game rather than relying on old card-stat claims.",
    content: `## What is confirmed (checked 29 November 2026)

Konami's [v6.0.0 notes](https://www.konami.com/efootball/en/page/v6/versioninfo_v6-00) say managers with **two Link-up Plays** were introduced; their Auto-pick option can try to satisfy activation conditions. The notes do not verify the Wenger or Arteta prices, proficiency ratings, skill combinations or player lists previously stated at this URL.

Konami's [National Legends page](https://www.konami.com/efootball/en-us/page/national-legends) lists a **Victor Wanyama Starter Set for Kenya** on mobile and a Selection Contract Pack open to multiple regions/platforms. Availability and purchase conditions depend on platform, country, time and the current store. This is **not** evidence of a separate November 900-Coin Epic pack or specific Wanyama stats.

## A practical in-game comparison

- Check a manager's currently displayed Team Playstyle proficiencies and **both** Link-up Play requirements before spending. The exact players and positions needed vary by manager.
- Check your region, platform, pack contents, price and expiry in the game or Konami's current notice. Do not assume a named Arsenal player appears in a particular box.
- Compare any card by its in-game version, not by another user's screenshot or a seller's asking price. Pack choices are gameplay decisions, not proof that an account can legally be transferred.

[Konami's terms](https://legal.konami.com/games/efootball/terms/tou/202607/en-us.html) restrict transfers of account access and virtual items except as expressly permitted. No marketplace badge or checklist changes that.`,
    author_name: "eFootballMarket Tactical Desk",
    cover_image_url: "/images/articles/ef27-wenger-arsenal-manager.jpg",
    is_pinned: false,
    is_published: true,
    views_count: 0,
    created_at: "2026-11-13T12:00:00.000Z",
    updated_at: "2026-11-29T00:00:00.000Z",
  },
  {
    id: "update-efootball-2027-v6-fluid-formation-overload",
    slug: "efootball-2027-v6-season-update-fluid-formation-overload-guide",
    category: "update",
    title: "eFootball v6.0 Tactical Changes: Fluid Formation, Overload & Dual Link-ups",
    summary: "Konami's v6.0 notes introduce separate attacking/defensive shapes, the Overload Team Playstyle, different playing styles for some cards and managers with two Link-up Plays. Suggestions are not guaranteed match outcomes.",
    content: `## Confirmed in Konami's v6.0.0 notes

The [official version notes](https://www.konami.com/efootball/en/page/v6/versioninfo_v6-00) introduce **Fluid Formation**: Game Plans can set attacking and defensive shapes, with an Auto-pick option for both when enabled. Some player cards can have distinct attacking and defensive Playing Styles. Konami also added **Overload**, which concentrates players on the ball side for short passing and a compact press, and managers with two Link-up Plays.

## Ways to experiment (editorial suggestions)

1. Set an attacking shape and a defensively compact shape in Game Plan. Check that the same players suit both roles before testing it in competitive play.
2. Overload creates ball-side options but may leave the far side open. Try switching play against it and use your own match results to assess the trade-off.
3. For a dual Link-up manager, read the actual in-game activation conditions; do not assume every named striker or midfielder qualifies.

These are tactical ideas, not official guaranteed 4v3 matchups, stamina thresholds or promises about a specific manager pack. Features and control layouts can differ by device and subsequent updates. [Konami's v6.1 notes](https://www.konami.com/efootball/en/page/v6/versioninfo_v6-10) describe later token and event changes.`,
    author_name: "eFootballMarket Tactical Desk",
    cover_image_url: "/images/articles/ef27-fluid-formation-konami.jpg",
    is_pinned: false,
    is_published: true,
    views_count: 0,
    created_at: "2026-11-10T09:00:00.000Z",
    updated_at: "2026-11-29T00:00:00.000Z",
  },
  {
    id: "guide-efootball-v6-1-select-skill-position-tokens",
    slug: "efootball-v6-1-select-skill-and-select-position-tokens-guide",
    category: "efootball_news",
    title: "Select Skill & Position Tokens in eFootball v6.1: Official 100-Token Rules",
    summary: "Konami says 100 Select Skill Tokens or 100 Select Position Tokens allow a choice from options eligible for that player. Advanced Skill Tokens were converted at 1:20 in v6.1.0; check the current training menu.",
    content: `## The official rule

Konami's [v6.1.0 notes](https://www.konami.com/efootball/en/page/v6/versioninfo_v6-10) say **100 Select Skill Tokens** let you choose a skill from those available in Skill Training. **100 Select Position Tokens** let you choose a Position Proficiency from those available **to the selected player**. They do not let every player learn every role.

Konami's [item-change notice](https://www.konami.com/efootball/en/topic/news/5888) says Advanced Skill Tokens were retired and each remaining token converted into **20 Select Skill Tokens** during the v6.1.0 update. The notice does not promise a particular future token drop rate, source, card build or booster-crafting odds.

## Before spending

- Open the selected player's eligible skills and positions in the current training menu; check the result on that player before committing a 100-token stack.
- Treat any suggested skill priority as a matter of playstyle, not a guaranteed competitive advantage.
- Compare event rewards using the current in-game notice. [Showdown](https://www.konami.com/efootball/en/page/v6/versioninfo_v6-10) offers more rewards as you advance, but the cited version notes do not promise Select Tokens from every run.`,
    author_name: "eFootballMarket Meta Desk",
    cover_image_url: "/images/articles/ef27-select-tokens-yamal.jpg",
    is_pinned: false,
    is_published: true,
    views_count: 0,
    created_at: "2026-11-09T14:00:00.000Z",
    updated_at: "2026-11-29T00:00:00.000Z",
  },
  {
    id: "guide-dual-link-up-managers-90-proficiency",
    slug: "efootball-2027-dual-link-up-managers-90-proficiency-meta",
    category: "efootball_news",
    title: "Dual Link-up Managers in eFootball v6.0: Check the Activation Conditions",
    summary: "Konami confirms that v6.0 added managers with two Link-up Plays and an Auto-pick option that can satisfy activation conditions. Specific Klopp, Conte, Kovač and Mourinho pack stats must be checked in-game.",
    content: `## Dual Link-up Play: the source-checked part

Konami's [v6.0.0 notes](https://www.konami.com/efootball/en/page/v6/versioninfo_v6-00) introduce managers with **two Link-up Plays** and say Auto-pick, when set to By Stats/Link-up Play, can adjust a lineup to satisfy their activation conditions. They do not establish the individual manager pack costs, player ratings or specific tactics previously listed here.

## How to choose for your own team

1. Compare the manager's in-game playstyle proficiencies with how you actually play. A high number alone does not guarantee better results.
2. Read the specified positions and styles for **each** Link-up Play on the in-game manager screen. Make sure eligible players are in the right slots.
3. Test your attack/defence shape offline before relying on it in ranked play; try the Auto-pick suggestion and then check whether it leaves gaps.
4. Check current region, platform, availability and price in the live store before spending Coins. This guide does not confirm an individual Klopp, Conte, Kovač or Mourinho bundle.

If you are reviewing a seller-listed squad, its claimed manager inventory is not proof of transferable ownership. [Konami's terms](https://legal.konami.com/games/efootball/terms/tou/202607/en-us.html) restrict account access and virtual-item transfers except as expressly permitted.`,
    author_name: "eFootballMarket Meta Desk",
    cover_image_url: "/images/articles/ef27-klopp-linkup-manager.jpg",
    is_pinned: false,
    is_published: true,
    views_count: 0,
    created_at: "2026-11-08T15:30:00.000Z",
    updated_at: "2026-11-29T00:00:00.000Z",
  },
  {
    id: "guide-dynamic-volley-and-2026-showtime-skills",
    slug: "efootball-2027-dynamic-volley-and-new-show-time-skills-meta",
    category: "efootball_news",
    title: "Dynamic Volley in eFootball v6.0: Official Input & Sensible Practice",
    summary: "Konami introduced Dynamic Volley in v6.0: use the Stunning Shot command while a suitable ball is airborne. The official notes do not verify the player-specific Show Time skill rankings formerly listed here.",
    content: `## Dynamic Volley, as Konami describes it

According to [Konami's v6.0.0 notes](https://www.konami.com/efootball/en/page/v6/versioninfo_v6-00), the **Dynamic Volley** gives players a shooting option while striking an airborne ball or receiving a lofted pass. Enter the **Stunning Shot** command while the ball is in the air. Konami also says an ordinary shot may now result in a volley instead of a weak header in some low-loft situations, depending on ball height.

## Practice without assuming one universal control layout

- Check the current in-game controls for Stunning Shot on your device and control scheme; touch and controller layouts are not identical.
- Try it against AI with varied cross heights and allow time for the shot input before the ball reaches the player.
- A new animation is not a guarantee that any particular player will score. Player-specific card skills, pack contents and a ranking of Show Time skills were not established by the cited release notes and have been removed from this page.

For other confirmed changes, see the [v6.0 formation guide](/news/efootball-2027-v6-season-update-fluid-formation-overload-guide).`,
    author_name: "eFootballMarket Tactical Desk",
    cover_image_url: "/images/articles/ef27-dynamic-volley-konami.jpg",
    is_pinned: false,
    is_published: true,
    views_count: 0,
    created_at: "2026-11-07T12:00:00.000Z",
    updated_at: "2026-11-29T00:00:00.000Z",
  },
  {
    id: "update-showdown-and-custom-tournaments-efootball-2027",
    slug: "efootball-2027-showdown-mode-and-custom-tournaments-guide",
    category: "update",
    title: "Showdown & Custom Tournaments: What Konami's v6.0–v6.1 Notes Confirm",
    summary: "Showdown ends an attempt on a loss and rewards progress; v6.0 Custom Tournaments support up to eight players, including live spectating by the host. Event rewards and entry rules can change.",
    content: `## Showdown: a win-or-exit PvP event

Konami's [v6.1.0 notes](https://www.konami.com/efootball/en/page/v6/versioninfo_v6-10) describe **Showdown** as a tournament-style PvP event where only winners advance and an attempt ends on a loss. More progress yields more rewards. The first event was scheduled for 16 October 2026. The notes do not guarantee Select Skill Tokens, a fixed entry allowance or a particular reward from any run; check the current event screen.

## Custom Tournament: up to eight players

Konami's [v6.0.0 notes](https://www.konami.com/efootball/en/page/v6/versioninfo_v6-00) say a player can join or host a knockout tournament for up to **eight players**. Hosts may spectate other participants' matches in real time, and regulations can limit eligible teams or players. Check current in-game controls before advertising a format or taking entry fees.

The marketplace's [Tournaments Arena](/tournaments) is a separate community feature, not Konami's official competition or an assurance of prizes. Review its rules and any payment terms before joining.`,
    author_name: "eFootballMarket Competitions Desk",
    cover_image_url: "/images/articles/ef27-custom-tournament-bracket.jpg",
    is_pinned: false,
    is_published: true,
    views_count: 0,
    created_at: "2026-11-06T11:00:00.000Z",
    updated_at: "2026-11-29T00:00:00.000Z",
  },
  {
    id: "guide-efootball-league-ranked-rules-match-analysis",
    slug: "efootball-league-division-1-no-relegation-match-analysis-guide",
    category: "efootball_news",
    title: "eFootball League v5.5 Ranked Changes: No Mid-Phase Division 1–3 Relegation",
    summary: "Konami's v5.5 notes confirm no mid-Phase relegation from Divisions 1–3, previous-Phase Division affects starting Rating, PvP Smart Assist cannot be toggled mid-match, and up to 20 Game Plan Lists.",
    content: `## The official ranked-rule changes

Konami's [v5.5.0 version notes](https://www.konami.com/efootball/en/page/v5/versioninfo_v5-50) say players in **Divisions 1, 2 and 3** are no longer relegated in the middle of a Phase, even at that Division's lowest Rating. This does **not** promise permanent placement across future Phases. The previous Phase's reached Division affects the next Phase's starting PvP Rating. Konami also increased the maximum number of Game Plan Lists to **20** and says Smart Assist cannot be changed during a PvP match.

## Review your matches without inventing guarantees

- If you have access to an in-game match analysis screen, compare recent chances conceded and experiment with a different defence shape. Menus and available metrics depend on the current version.
- Keep a stable connection and use the graphics settings your device can sustain. No setting can guarantee a 60 FPS frame rate, low latency or a particular matchmaking quality.
- Test any tactical change against AI or friends before using it in ranked matches. Your opponent, device, connection and event rules still matter.

Check the [current Konami notices](https://www.konami.com/efootball/en/) for later rule changes rather than treating this dated guide as a live tournament contract.`,
    author_name: "eFootballMarket Editorial Desk",
    cover_image_url: "/images/articles/ef27-match-analysis-konami.jpg",
    is_pinned: false,
    is_published: true,
    views_count: 0,
    created_at: "2026-11-05T10:00:00.000Z",
    updated_at: "2026-11-29T00:00:00.000Z",
  },
  {
    id: "announcement-efootball-championship-2027-300k-caf",
    slug: "efootball-championship-2027-300k-prize-pool-and-caf-afcon-roadmap",
    category: "announcement",
    title: "eFootball Championship 2027: $300,000 Prize Pool & Expanded World Finals",
    summary: "Konami announced a $300,000 total 2027 prize pool (up from $100,000) and 24 World Finals qualification places in each of Console and Mobile. Qualification includes Club, Open and Local events.",
    content: `## What Konami announced in October 2026

Konami's [Championship 2027 press release](https://www.konami.com/games/eu/en/topics/19351/) says the **total prize pool rises from $100,000 to $300,000**. World Finals qualification places increase from **16 to 24 in each of the Console and Mobile divisions**. This is the total competition prize pool, **not** a payout promised to every qualifier.

The official pathway includes **Club Events**, the worldwide **Open**, and **Local Events** in participating countries or territories. The World Finals are scheduled for **summer 2027**. The FC Internazionale Milano Club Event began on 8 October 2026. Top placements in its in-game Round 3 Ranking Event may be eligible for Show Time rewards; read each event's published rules.

## What has not been confirmed here

The cited announcement does not establish the regional qualification dates, a specific Africa Regional Final, the six-club calendar or a CAF/AFCON content roadmap previously listed at this URL. Do not arrange travel or enter a paid bracket based on those removed claims. For local community events, see our separate [Tournaments Arena](/tournaments) and its own rules.`,
    author_name: "eFootballMarket Esports Desk",
    cover_image_url: "/images/articles/ef27-championship-2027-trophy.jpg",
    is_pinned: false,
    is_published: true,
    views_count: 0,
    created_at: "2026-11-04T09:00:00.000Z",
    updated_at: "2026-11-29T00:00:00.000Z",
  },
  {
    id: "update-november-2026-pack-watch-squad-valuation",
    slug: "efootball-2027-november-pack-watch-quaresma-ballon-dor-black-friday",
    category: "update",
    title: "November 2026 eFootball Watch: Confirmed Campaign & Training Changes",
    summary: "A source-checked overview of the November Black Friday campaign and v6.1 token system. Individual pack odds, card ratings, manager prices and resale values must be checked independently.",
    content: `## Separate confirmed notices from pack speculation

Konami's [Black Friday campaign notice](https://www.konami.com/efootball/en/topic/promotion/campaign/947/) confirms the **12 November–3 December** Campaign Hub, a Platinum Ticket with a **chance** of up to **5,000 Coins**, a Highlight: Arsenal FC login Chance Deal, and a new Thierry Henry Legend Player Card with a Stadium Element. The [v6.1.0 notes](https://www.konami.com/efootball/en/page/v6/versioninfo_v6-10) confirm the Select Skill and Position Token options described in our [training guide](/news/efootball-v6-1-select-skill-and-select-position-tokens-guide).

The earlier version of this page listed unverified individual player ratings, pack sizes and purchase prices. Those are not supported by the cited notices and are omitted. To compare a current offer:

1. Check the live in-game pack, player list, expiry and draw probabilities on your device before spending Coins.
2. Keep a budget for chance draws; a maximum prize is not a typical or guaranteed outcome.
3. Treat seller-listed account prices as asking prices, not completed-sale data or a card valuation. An image of a card does not prove transferable control.

[Konami's terms](https://legal.konami.com/games/efootball/terms/tou/202607/en-us.html) restrict selling and transferring account access and virtual goods except as expressly permitted. The marketplace cannot override those terms or promise that Coins and all assets transfer unchanged between platforms.`,
    author_name: "eFootballMarket Editorial Team",
    cover_image_url: "/images/articles/ef27-messi-yamal-season-art.jpg",
    is_pinned: false,
    is_published: true,
    views_count: 0,
    created_at: "2026-11-03T13:00:00.000Z",
    updated_at: "2026-11-29T00:00:00.000Z",
  },
  {
    id: "guide-verify-clean-konami-id-k-id-escrow-2027",
    slug: "how-to-verify-clean-konami-id-before-releasing-escrow",
    category: "escrow_guide",
    title: "Konami ID & Marketplace Checkout: A Buyer Safety Checklist",
    summary: "Understand Konami's transfer restrictions, never share OTPs, check an order's actual inspection deadline and raise issues in the Order Room. A checklist cannot guarantee a transfer or refund.",
    content: `## Read Konami's terms before any transaction

[Konami's eFootball terms](https://legal.konami.com/games/efootball/terms/tou/202607/en-us.html), last updated 13 August 2026, prohibit selling, trading, transferring or providing access to Account IDs, passwords, associated settings and virtual goods except as expressly permitted. Marketplace checks do **not** authorize an otherwise prohibited transfer, prevent account recovery or guarantee future access. If the transaction conflicts with those terms, do not proceed.

Konami's terms also discuss **k-ID** age verification and parental/guardian consent. They do not guarantee that a particular account is unrestricted. Do not solicit a child's personal information or try to bypass a guardian restriction.

## If you have an eligible marketplace order

1. Use only a **published listing and marketplace checkout** if seeking our order protections. Do not pay a stranger by direct M-Pesa or send a deposit to a personal number. Check the specific Order Room and the [current escrow policy](/escrow-guarantee) for the applicable inspection and recovery deadlines; they are not a universal 24-hour promise.
2. Do not share passwords, recovery codes or one-time codes with a stranger, even one claiming to be staff. Never use a seller's screenshot as proof of control or as a substitute for the actual Order Room record.
3. If access, listing details or account status do not match what was agreed, raise a dispute **within the displayed deadline** and preserve evidence through the private support/order channels. An allegation does not by itself guarantee a refund; staff review the evidence and handle approved refunds under the [dispute policy](/dispute-policy).
4. If you suspect unauthorized access to an account you legitimately control, contact Konami through its official support channels. Do not use third-party instructions to defeat Konami's account or guardian controls.

The platform's [account-recovery claim flow](/orders) freezes a held remainder only when an eligible order is inside its recovery window. It does not reverse an already paid seller amount or issue an automatic M-Pesa refund.`,
    author_name: "eFootballMarket Trust & Safety",
    cover_image_url: "/images/articles/ef27-konami-security-pin.jpg",
    is_pinned: false,
    is_published: true,
    views_count: 0,
    created_at: "2026-11-02T09:30:00.000Z",
    updated_at: "2026-11-29T00:00:00.000Z",
  },
  {
    id: "alert-konami-ban-waves-and-kenya-account-scams-2026",
    slug: "efootball-account-scams-and-konami-ban-waves-kenya-2026",
    category: "scammer_alert",
    title: "eFootball Account Safety: OTP Theft, Fake Payments & Unverified Claims",
    summary: "Practical ways to avoid impersonation, fake payment screenshots and stolen credentials. Konami's terms restrict account trades; a blank moderated-incident lookup is not proof of safety.",
    content: `## Verify the payment and protect your credentials

A convincing M-Pesa screenshot or message forwarded by a stranger is not a confirmed marketplace payment. Use your **own Order Room** to check whether a published listing has an eligible paid order. Do not accept direct social-media transfers as protected checkout orders. Never disclose a Konami password, recovery code or one-time passcode to someone offering to view or buy a squad.

[Konami's terms of use](https://legal.konami.com/games/efootball/terms/tou/202607/en-us.html) forbid unauthorized automation, bots, hacks or modified software, and restrict selling or transferring account access and virtual items except as expressly permitted. They also allow Konami to restrict access for violations. An older version of this page asserted a specific October 2026 ban wave and local incident patterns without evidence; those claims have been removed. We cannot verify or predict which individual accounts Konami may restrict.

## Report privately; check cautiously

- Search a **complete phone number or exact handle** with our [moderated incident lookup](/scammer-check). It shows only reviewed reports; **no result is not a clean bill of health** and an unavailable lookup is not a negative result.
- Report an alleged incident using the private form. Do not publish another person's phone, private chats or financial details as an accusation. Staff review evidence before any contact-free public summary appears.
- If a marketplace order is involved, open the Order Room or [contact support](/contact) promptly and keep the transaction inside the platform. The [dispute policy](/dispute-policy) defines the review process and deadlines; compensation is not automatic.`,
    author_name: "eFootballMarket Trust & Safety",
    cover_image_url: "/images/articles/ef27-stadium-night-lights.jpg",
    is_pinned: false,
    is_published: true,
    views_count: 0,
    created_at: "2026-11-01T10:00:00.000Z",
    updated_at: "2026-11-29T00:00:00.000Z",
  },
];
