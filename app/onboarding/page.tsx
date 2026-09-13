import { redirect } from "next/navigation";

export default function OnboardingRoute() {
  redirect("/?intent=onboarding");
}
