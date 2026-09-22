import Link from "next/link";

export default function PrivacyPage() {
  return (
    <main className="legal-page">
      <Link href="/">← Back to FlowHF</Link>
      <p className="eyebrow">FLOW HEALTH &amp; FITNESS</p>
      <h1>Privacy Notice</h1>
      <p>Last updated September 13, 2026</p>
      <h2>Information connected to your account</h2>
      <p>Your questionnaire answers, preferences, plans, and progress are stored for your account so they can be restored across supported devices. One user’s information is not used as another user’s plan data.</p>
      <h2>Device information</h2>
      <p>Temporary drafts and cached information may remain on the device. Clearing device data does not delete information already synced to your account.</p>
      <h2>Payments</h2>
      <p>Stripe processes payment details. FlowHF stores subscription status and billing identifiers needed to provide access, but does not store complete card numbers.</p>
      <h2>Your choices</h2>
      <h2>Photo analysis</h2>
      <p>When you request kitchen or meal-photo analysis, your photo is sent through FlowHF to OpenRouter and its selected model provider. Provider retention policies apply; FlowHF does not guarantee on-device processing or immediate provider deletion. Avoid faces, addresses and sensitive personal information. Reviewed inventory and meal entries are saved to your account only when you confirm them. Body photo/video previews are temporary browser previews, not sent to this analysis service.</p>
      <p>You can edit saved profile information and use the privacy controls in Profile. Contact support before uploading sensitive media if you need details about storage and retention.</p>
    </main>
  );
}
