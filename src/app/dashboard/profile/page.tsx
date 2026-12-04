import { permanentRedirect } from "next/navigation";

export default function DashboardProfileRedirectPage() {
  permanentRedirect("/profile");
}
