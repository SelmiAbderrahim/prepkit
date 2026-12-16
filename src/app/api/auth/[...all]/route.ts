import { auth } from "@/server/auth/auth";
import { withSignInRateLimit } from "@/server/auth/sign-in-rate-limit";

const handler = withSignInRateLimit(auth.handler);

export { handler as GET, handler as POST };
