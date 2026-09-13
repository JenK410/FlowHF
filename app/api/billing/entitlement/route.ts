import { verifiedUser } from "../../../../lib/supabase-auth-server";

export async function GET(request: Request) {
  const user = await verifiedUser(request);
  if (!user)
    return Response.json(
      { active: false, status: "signed-out" },
      { status: 401, headers: { "cache-control": "private, no-store" } },
    );

  return Response.json(
    {
      active: true,
      status: "included",
      tier: "all",
      subscriptionRequired: false,
    },
    { headers: { "cache-control": "private, no-store" } },
  );
}
