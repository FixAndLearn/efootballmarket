import { permanentRedirect } from "next/navigation";

export default async function BlogArticleRedirect({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  permanentRedirect(`/news/${slug}`);
}
