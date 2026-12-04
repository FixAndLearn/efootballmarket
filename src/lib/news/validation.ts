import { z } from "zod";
import { isSafeNewsImageUrl } from "@/lib/news/publishing";

const category = z.enum(["scammer_alert", "efootball_news", "escrow_guide", "announcement", "update"]);
const cover = z.string().trim().max(900).refine(isSafeNewsImageUrl, "Use a local article image, public Supabase image, or Unsplash HTTPS image.");
const fields = {
  title: z.string().trim().min(5).max(300),
  category,
  summary: z.string().trim().min(10).max(800),
  content: z.string().trim().min(20).max(40_000),
  cover_image_url: cover.nullable(),
  author_name: z.string().trim().min(2).max(150),
  is_pinned: z.boolean(),
  is_published: z.boolean(),
};

export const createNewsSchema = z.object({
  title: fields.title,
  category: fields.category.default("efootball_news"),
  summary: fields.summary,
  content: fields.content,
  cover_image_url: fields.cover_image_url.optional(),
  author_name: fields.author_name.optional(),
  is_pinned: fields.is_pinned.default(false),
  is_published: fields.is_published.default(true),
  sourceGuideSlug: z.string().regex(/^[a-z0-9-]{3,120}$/).optional(),
  broadcastNotification: z.boolean().default(false),
}).strict().refine((value) => value.is_published || !value.broadcastNotification,
  "Save a draft without a broadcast; publish it first.");

export const updateNewsSchema = z.object({
  title: fields.title.optional(),
  category: fields.category.optional(),
  summary: fields.summary.optional(),
  content: fields.content.optional(),
  cover_image_url: fields.cover_image_url.optional(),
  author_name: fields.author_name.optional(),
  is_pinned: fields.is_pinned.optional(),
  is_published: fields.is_published.optional(),
}).strict().refine((value) => Object.keys(value).length > 0, "Provide at least one change.");
