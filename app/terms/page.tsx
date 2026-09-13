import Link from "next/link";

export default function TermsPage() {
  return (
    <main className="legal-page">
      <Link href="/">← Back to FlowHF</Link>
      <p className="eyebrow">FLOW HEALTH &amp; FITNESS</p>
      <h1>Terms of Use</h1>
      <p>Last updated September 13, 2026</p>
      <h2>Your account</h2>
      <p>You are responsible for keeping your sign-in information secure and for information entered through your account.</p>
      <h2>Fitness and nutrition information</h2>
      <p>FlowHF provides general educational fitness and nutrition planning. It does not diagnose or treat medical conditions and is not a substitute for advice from a qualified professional.</p>
      <h2>Subscriptions</h2>
      <p>Flow+ is billed at the price and frequency shown before checkout. You must explicitly confirm payment through Stripe. You may manage or cancel an active subscription through the billing controls provided in your account.</p>
      <h2>Acceptable use</h2>
      <p>Do not misuse the service, attempt to access another person’s data, or interfere with its operation.</p>
    </main>
  );
}
