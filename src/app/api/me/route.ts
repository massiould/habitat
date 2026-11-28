import { needsOnboarding, requireUser } from "@/lib/auth";
import { route } from "@/lib/http";

export const GET = route(async () => {
  const u = await requireUser();
  return Response.json({
    role: u.role,
    needsOnboarding: needsOnboarding(u),
    emailVerified: !!u.emailVerifiedAt,
    mustChangePassword: u.mustChangePassword,
    email: u.email,
    pendingEmail: u.emailCodeFor,
    hasInitials: !!u.initialsPng,
  });
});
