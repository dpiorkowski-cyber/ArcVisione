import createMiddleware from "next-intl/middleware";
import { routing } from "./i18n/routing";

export default createMiddleware(routing);

export const config = {
  // Wszystko poza API, plikami Next.js i plikami z rozszerzeniem (favicon, obrazy).
  matcher: "/((?!api|_next|_vercel|.*\..*).*)",
};
