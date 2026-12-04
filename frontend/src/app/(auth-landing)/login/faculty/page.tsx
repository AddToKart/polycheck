"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Mail, Lock, Eye, EyeOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, type MfaChallengeInfo } from "@/lib/api-client";
import { MfaLoginStep } from "@/components/auth/MfaLoginStep";
import { PendingPasswordChange } from "@/components/auth/PendingPasswordChange";

import { MaintenancePage } from "@/components/maintenance/MaintenancePage";
import { useLanding } from "../../landing-context";
import type { User } from "@polycheck/shared";

export default function FacultyLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [pendingUser, setPendingUser] = useState<User | null>(null);
  const [maintenance, setMaintenance] = useState<{ message?: string; estimatedEnd?: string } | null>(null);
  const [mfaChallenge, setMfaChallenge] = useState<MfaChallengeInfo | null>(null);
  const { exitingRoute } = useLanding();

  useEffect(() => setHydrated(true), []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const user = await api.loginFaculty(email, password);
      if (user) afterSignIn(user);
      else setError("Invalid email or password.");
    } catch (err: any) {
      if (err?.code === "mfa_required" && err?.mfa) {
        setMfaChallenge(err.mfa);
      } else if (err?.code === "system_maintenance") {
        setMaintenance({ message: err.message, estimatedEnd: err.estimatedEnd });
      } else {
        setError(err.message || "Invalid email or password.");
      }
    } finally {
      setLoading(false);
    }
  };

  function afterSignIn(user: User) {
    if (user.mustChangePassword) setPendingUser(user);
    else router.push("/faculty");
  }

  if (maintenance) {
    return (
      <div className="flex-1 flex items-center justify-center p-8 md:p-12 lg:p-16">
        <MaintenancePage
          embedded
          showAdminLogin={false}
          message={maintenance.message}
          estimatedEnd={maintenance.estimatedEnd}
        />
      </div>
    );
  }

  if (pendingUser) {
    return (
      <div className="flex-1 flex items-center justify-center p-8 md:p-12 lg:p-16">
        <div className="w-full max-w-md">
          <PendingPasswordChange
            user={pendingUser}
            onDone={() => router.push("/faculty")}
            onCancel={() => {
              void api.logout();
              setPendingUser(null);
            }}
          />
        </div>
      </div>
    );
  }

  if (mfaChallenge) {
    return (
      <div className="flex-1 flex items-center justify-center p-8 md:p-12 lg:p-16">
        <div className="w-full max-w-md">
          <MfaLoginStep
            email={email}
            password={password}
            challenge={mfaChallenge}
            onSignedIn={(user) => {
              setMfaChallenge(null);
              setPassword("");
              afterSignIn(user);
            }}
            onBack={() => {
              setMfaChallenge(null);
              setPassword("");
            }}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex items-center justify-center p-8 md:p-12 lg:p-16">
      <div
        className={`w-full max-w-md transition-all duration-300 ease-in-out ${
          exitingRoute
            ? "opacity-0 translate-y-8 scale-[0.97]"
            : "opacity-100 translate-y-0 animate-fade-in-up"
        }`}
      >
        <div className="mb-8">
          <p className="text-xs font-sans font-bold uppercase tracking-wider text-zinc-400 mb-2">
            Authentication Required
          </p>
          <h2 className="text-3xl font-heading font-bold text-foreground">
            Sign In
          </h2>
        </div>

        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="space-y-3">
            <Label
              htmlFor="email"
              className="uppercase tracking-widest text-xs text-zinc-500"
            >
              Email Address
            </Label>
            <div className="relative">
              <div className="absolute left-0 top-0 bottom-0 w-12 flex items-center justify-center bg-zinc-100 dark:bg-zinc-800 border border-r-0 border-zinc-200 dark:border-zinc-700">
                <Mail className="w-5 h-5 text-zinc-500" />
              </div>
              <Input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="faculty@example.edu.ph"
                className="pl-16 h-12 bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-700 text-lg rounded-none focus-visible:ring-maroon dark:focus-visible:ring-golden"
                required
              />
            </div>
          </div>

          <div className="space-y-3">
            <Label
              htmlFor="password"
              className="uppercase tracking-widest text-xs text-zinc-500"
            >
              Password
            </Label>
            <div className="relative">
              <div className="absolute left-0 top-0 bottom-0 w-12 flex items-center justify-center bg-zinc-100 dark:bg-zinc-800 border border-r-0 border-zinc-200 dark:border-zinc-700">
                <Lock className="w-5 h-5 text-zinc-500" />
              </div>
              <Input
                id="password"
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="pl-16 pr-12 h-12 bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-700 text-lg rounded-none focus-visible:ring-maroon dark:focus-visible:ring-golden"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300 focus:outline-none"
              >
                {showPassword ? (
                  <EyeOff className="w-5 h-5" />
                ) : (
                  <Eye className="w-5 h-5" />
                )}
              </button>
            </div>
          </div>

          {error && (
            <div className="p-4 rounded-none bg-red-50 dark:bg-red-900/20 border-l-4 border-red-600 text-red-700 dark:text-red-400 text-sm font-medium">
              {error}
            </div>
          )}

          <div className="pt-2">
            <Button
              type="submit"
              disabled={!hydrated || loading}
              className="w-full h-12 text-base font-bold tracking-wide uppercase bg-maroon hover:bg-maroon-dark text-white rounded-none transition-all duration-300 relative overflow-hidden group"
            >
              <span className="relative z-10">
                {loading ? "Signing in..." : "Sign in"}
              </span>
              <div className="absolute inset-0 bg-black/10 translate-y-full group-hover:translate-y-0 transition-transform duration-300 ease-in-out"></div>
            </Button>
          </div>
        </form>


      </div>
    </div>
  );
}
