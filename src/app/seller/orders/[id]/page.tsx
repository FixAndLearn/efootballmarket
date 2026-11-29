import { redirect } from "next/navigation";

interface SellerOrderRedirectProps {
  params: Promise<{
    id: string;
  }>;
}

export default async function SellerOrderRedirectPage({ params }: SellerOrderRedirectProps) {
  const { id } = await params;
  redirect(`/orders/${id}`);
}
