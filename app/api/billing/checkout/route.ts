export async function POST() {
  return Response.json(
    {
      error:
        "FlowHF subscriptions are currently unavailable. Full access is included with every account.",
      subscriptionRequired: false,
    },
    { status: 410, headers: { "cache-control": "no-store" } },
  );
}
