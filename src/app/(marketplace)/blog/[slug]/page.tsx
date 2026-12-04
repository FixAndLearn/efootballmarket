import { notFound, permanentRedirect } from "next/navigation";
import { isValidNewsIdentifier } from "@/lib/news/publishing";

export default async function BlogArticleRedirect({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  if (!isValidNewsIdentifier(slug)) notFound();
  permanentRedirect(`/news/${encodeURIComponent(slug)}`);
}
