import { withSupabase } from "@supabase/server";

const currentUser = withSupabase({ auth: "user" }, async (_, ctx) => {
  const id = ctx.jwtClaims?.sub;
  if (!id) return new Response(null, { status: 401 });
  return Response.json({ id }, {
    headers: { "Cache-Control": "private, no-store" },
  });
});

export async function GET(request: Request) {
  return currentUser(request);
}
