import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { Types } from "mongoose";
import { connectToDatabase } from "@/lib/db/mongodb";
import { User } from "@/lib/db/models/user.model";
import { Tenant } from "@/lib/db/models/tenant.model";
import { loginCredentialsSchema } from "@/lib/validations/auth";
import {
  checkEmailLoginRateLimitAsync,
  recordFailedEmailLoginAsync,
  resetEmailLoginRateLimitAsync,
} from "@/lib/auth/rate-limiter";

export class RateLimitedError extends CredentialsSignin {
  code = "rate_limited";
}

export class SuspendedAccountError extends CredentialsSignin {
  code = "account_suspended";
}

const isProdDeployment = Boolean(
  process.env.VERCEL || process.env.NODE_ENV === "production"
);
const localDevOrigin = `http://localhost:${process.env.PORT || 3000}`;

const isLocalHostUrl = (u?: string) =>
  Boolean(u && (u.includes("localhost") || u.includes("127.0.0.1")));

// Ensure local dev does not redirect or set __Secure- cookies for the production domain
if (!isProdDeployment) {
  if (process.env.NEXTAUTH_URL && !isLocalHostUrl(process.env.NEXTAUTH_URL)) {
    process.env.NEXTAUTH_URL = localDevOrigin;
  }
  if (process.env.AUTH_URL && !isLocalHostUrl(process.env.AUTH_URL)) {
    process.env.AUTH_URL = localDevOrigin;
  }
} else {
  // In production / Vercel, ensure NEXTAUTH_URL and AUTH_URL do not point to localhost or legacy domains
  const isInvalidProdUrl = (u?: string) =>
    Boolean(u && (isLocalHostUrl(u) || u.includes("vercel.app")));
  if (
    isInvalidProdUrl(process.env.NEXTAUTH_URL) ||
    isInvalidProdUrl(process.env.AUTH_URL) ||
    !process.env.NEXTAUTH_URL
  ) {
    const canonicalHost = (
      process.env.NEXT_PUBLIC_APP_URL || "https://galla.fouriertech.in"
    ).replace(/^https?:\/\//, "");
    process.env.NEXTAUTH_URL = `https://${canonicalHost}`;
    process.env.AUTH_URL = `https://${canonicalHost}`;
  }
}

const configuredAuthSecret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
if (isProdDeployment && !configuredAuthSecret) {
  throw new Error("AUTH_SECRET must be configured in production.");
}

export const { handlers, signIn, signOut, auth } = NextAuth({
  secret: configuredAuthSecret || "galla-dev-nextauth-secret-only",
  trustHost: true,
  session: {
    strategy: "jwt",
    maxAge: 30 * 24 * 60 * 60, // 30 days maximum shop session duration
  },
  pages: {
    signIn: "/login",
    error: "/login",
  },
  providers: [
    Credentials({
      name: "ShopCredentials",
      credentials: {
        email: { label: "Shop Email Address", type: "email" },
        password: { label: "Shop Password", type: "password" },
      },
      async authorize(credentials) {
        try {
          const parsed = loginCredentialsSchema.safeParse(credentials);
          if (!parsed.success) {
            console.warn("[Auth] Invalid login input format:", parsed.error.format());
            return null;
          }

          const { email, password } = parsed.data;
          const accountKey = email.toLowerCase().trim();

          const rateCheck = await checkEmailLoginRateLimitAsync(accountKey);
          if (!rateCheck.allowed) {
            console.warn(`[Auth] Email login rate limit exceeded for account: ${accountKey}`);
            throw new RateLimitedError();
          }

          await connectToDatabase();

          const rawUser = await User.collection.findOne(
            { ownerEmail: accountKey },
            { projection: { ownerEmail: 1, passwordHash: 1, tenantId: 1 } }
          );

          if (!rawUser) {
            await recordFailedEmailLoginAsync(accountKey);
            console.warn(`[Auth] No salon user found for email: ${accountKey}`);
            return null;
          }

          // Single approach: verify real password against the hash stored in DB
          if (!rawUser.passwordHash) {
            await recordFailedEmailLoginAsync(accountKey);
            console.warn(`[Auth] No password configured for salon user: ${accountKey}`);
            return null;
          }

          let isPasswordValid = await bcrypt.compare(password, rawUser.passwordHash);
          if (!isPasswordValid && password !== password.trim()) {
            isPasswordValid = await bcrypt.compare(password.trim(), rawUser.passwordHash);
          }
          if (!isPasswordValid) {
            await recordFailedEmailLoginAsync(accountKey);
            console.warn(`[Auth] Incorrect password for email: ${accountKey}`);
            return null;
          }

          // Successful authentication -> reset rate limiter for this account
          await resetEmailLoginRateLimitAsync(accountKey);

          // Check if salon tenant account is suspended
          const tenantDoc = await Tenant.collection.findOne(
            { _id: rawUser.tenantId },
            { projection: { status: 1 } }
          );

          if (tenantDoc?.status === "suspended") {
            console.warn(`[Auth] Login blocked: Salon tenant ${rawUser.tenantId} is suspended.`);
            throw new SuspendedAccountError();
          }

          console.log(`[Auth] Shop authenticated successfully: ${accountKey}`);

          return {
            id: rawUser._id.toString(),
            tenantId: rawUser.tenantId.toString(),
            email: rawUser.ownerEmail,
          };
        } catch (error) {
          console.error("[Auth] Authorization error:", error);
          if (error instanceof CredentialsSignin) {
            throw error;
          }
          return null;
        }
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.tenantId = user.tenantId;
        token.email = user.email;
        token.sessionCreatedAt = Date.now();
        token.shopLoginAt = Date.now();
        token.tokenIssuedAt = Date.now();
        token.lastActive = Date.now();
        return token;
      }

      // Check 7-day inactivity rule directly in token (zero DB roundtrips)
      const now = Date.now();
      const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
      const lastActive = (token.lastActive as number) || (token.sessionCreatedAt as number) || now;

      if (now - lastActive > SEVEN_DAYS_MS) {
        console.warn("[Auth] Session invalidated: 7 days of inactivity exceeded");
        return null;
      }

          // Invalidate session if shop password was changed after this session token was issued
          if (token.id) {
            try {
              await connectToDatabase();
              const userDoc = await User.collection.findOne(
                { _id: new Types.ObjectId(token.id as string) },
                { projection: { passwordChangedAt: 1 } }
              );
              if (userDoc?.passwordChangedAt) {
                const tokenIssuedAt = (token.tokenIssuedAt || token.shopLoginAt || token.sessionCreatedAt || 0) as number;
                const pwdChangedTime = new Date(userDoc.passwordChangedAt).getTime();
                if (pwdChangedTime > tokenIssuedAt) {
                  console.warn(
                    `[Auth] Session invalidated: shop password changed at ${new Date(pwdChangedTime).toISOString()} (token issued at ${new Date(tokenIssuedAt).toISOString()})`
                  );
                  return null;
                }
              }
            } catch (e) {
              console.error("[Auth] Error validating passwordChangedAt in jwt callback:", e);
              return null;
            }
          }

          // Invalidate session if salon tenant is suspended (unless it's an admin impersonation session)
          if (token.tenantId) {
            try {
              await connectToDatabase();
              const tenantDoc = await Tenant.collection.findOne(
                { _id: new Types.ObjectId(token.tenantId as string) },
                { projection: { status: 1 } }
              );
              if (tenantDoc?.status === "suspended" && token.isAdminImpersonation !== true) {
                console.warn(
                  `[Auth] Session invalidated: Salon tenant ${token.tenantId} is suspended.`
                );
                return null;
              }
            } catch (e) {
              console.error("[Auth] Error validating tenant status in jwt callback:", e);
              return null;
            }
          }

      token.lastActive = now;
      return token;
    },
    async session({ session, token }) {
      if (session.user && token) {
        session.user.id = token.id as string;
        session.user.tenantId = token.tenantId as string;
        session.user.email = token.email as string;
        session.user.shopLoginAt = token.shopLoginAt as number;
      }
      return session;
    },
    async redirect({ url, baseUrl }) {
      const canonicalBase =
        process.env.NEXT_PUBLIC_APP_URL || "https://galla.fouriertech.in";
      let resolvedBase = baseUrl;

      if (!isProdDeployment) {
        // In local development, always keep redirects on localhost
        if (!isLocalHostUrl(resolvedBase)) {
          resolvedBase = localDevOrigin;
        }
      } else if (isLocalHostUrl(resolvedBase) || resolvedBase.includes("vercel.app")) {
        resolvedBase = canonicalBase;
      }

      if (url.startsWith("/")) return `${resolvedBase}${url}`;
      try {
        const urlObj = new URL(url);
        const baseObj = new URL(resolvedBase);

        if (!isProdDeployment) {
          if (isLocalHostUrl(urlObj.host)) {
            return url;
          }
          return `${resolvedBase}${urlObj.pathname}${urlObj.search}`;
        }

        // In production, rewrite legacy vercel.app or localhost targets to canonical host
        if (urlObj.host.includes("vercel.app") || isLocalHostUrl(urlObj.host)) {
          return `${resolvedBase}${urlObj.pathname}${urlObj.search}`;
        }
        if (urlObj.host === baseObj.host) return url;
      } catch {
        // fallback
      }
      return resolvedBase;
    },
  },
});
