import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { isLandingHostname } from "@/lib/auth/hq-host";
import { LandingPage } from "@/components/marketing/landing-page";

export default async function RootPage() {
  const hdrs = await headers();
  if (isLandingHostname(hdrs.get("host"))) {
    return <LandingPage />;
  }

  const session = await auth();

  if (session?.user) {
    redirect("/dashboard");
  }

  redirect("/login");
}
