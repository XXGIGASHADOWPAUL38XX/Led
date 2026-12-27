import { useId, useState, type FormEvent } from "react";
import { ArrowRight } from "lucide-react";
import { supabase } from "@/api/supabase";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export const authCallback = "/auth/callback";
export const passwordCallback = "/auth/reset-password";
export const returnToKey = "led.auth.returnTo";

type Mode = "sign-in" | "sign-up" | "forgot-password" | "new-password";
const titles = {
  "sign-in": "Sign in",
  "sign-up": "Create an account",
  "forgot-password": "Reset password",
  "new-password": "Choose a new password",
};

export function EmailAuthForm({
  message,
  recovering = false,
  onPasswordUpdated,
}: {
  message?: string;
  recovering?: boolean;
  onPasswordUpdated?: () => void;
}) {
  const id = useId();
  const [selectedMode, setMode] = useState<Mode>("sign-in");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const mode = recovering ? "new-password" : selectedMode;
  const client = supabase;

  function switchMode(next: Mode) {
    setMode(next);
    setError("");
    setNotice("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client || busy) return;
    const password = String(new FormData(event.currentTarget).get("password") ?? "");
    const { pathname, search, hash, origin } = window.location;
    const credentials = { email: email.trim(), password };
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (mode === "sign-in") {
        const { error } = await client.auth.signInWithPassword(credentials);
        if (error) throw error;
      } else if (mode === "new-password") {
        const { error } = await client.auth.updateUser({ password });
        if (error) throw error;
        onPasswordUpdated?.();
      } else {
        sessionStorage.setItem(returnToKey, pathname + search + hash);
        if (mode === "sign-up") {
          const { data, error } = await client.auth.signUp({
            ...credentials,
            options: { emailRedirectTo: origin + authCallback },
          });
          if (error) throw error;
          if (!data.session) {
            switchMode("sign-in");
            setNotice("Check your email for a confirmation link. Open it in this browser to finish signing up.");
          }
        } else {
          const { error } = await client.auth.resetPasswordForEmail(credentials.email, {
            redirectTo: origin + passwordCallback,
          });
          if (error) throw error;
          switchMode("sign-in");
          setNotice("If this address has an account, you’ll receive a reset link. Open it in this browser.");
        }
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      aria-labelledby={`${id}-heading`}
      onSubmit={(event) => void submit(event)}
      className="w-full max-w-[25rem] space-y-4 rounded-2xl border border-white/15 bg-[#10101a]/90 p-5 shadow-[0_24px_70px_#05030a66] backdrop-blur-md sm:p-7"
    >
      <h2 id={`${id}-heading`} className="text-xl font-semibold tracking-tight">
        {titles[mode]}
      </h2>
      {mode !== "new-password" && (
        <div className="space-y-2">
          <label htmlFor={`${id}-email`} className="block text-sm text-zinc-200">
            Email
          </label>
          <Input
            id={`${id}-email`}
            name="email"
            type="email"
            autoComplete="email"
            autoCapitalize="none"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
            disabled={busy || !client}
            className="h-11 bg-black/35 px-3 text-base"
          />
        </div>
      )}
      {mode !== "forgot-password" && (
        <div className="space-y-2">
          <label htmlFor={`${id}-password`} className="block text-sm text-zinc-200">
            {mode === "new-password" ? "New password" : "Password"}
          </label>
          <Input
            key={mode}
            id={`${id}-password`}
            name="password"
            type="password"
            autoComplete={mode === "sign-in" ? "current-password" : "new-password"}
            minLength={mode === "sign-in" ? undefined : 8}
            required
            disabled={busy || !client}
            className="h-11 bg-black/35 px-3 text-base"
          />
          {mode !== "sign-in" && <p className="text-xs text-zinc-400">Use at least 8 characters.</p>}
        </div>
      )}
      {message && (
        <p role="status" className="text-sm text-violet-100/85">
          {message}
        </p>
      )}
      {notice && (
        <p role="status" className="text-sm text-violet-100/85">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-rose-200">
          {error}
        </p>
      )}
      <Button
        type="submit"
        disabled={!client}
        loading={busy}
        className="h-11 w-full gap-3 rounded-full bg-violet-100 px-5 text-sm font-semibold text-[#171023] shadow-[0_8px_40px_#8c64ff30] hover:bg-white focus-visible:ring-violet-200"
      >
        {mode === "forgot-password" ? "Send reset link" : mode === "new-password" ? "Save password" : titles[mode]}
        <ArrowRight aria-hidden="true" className="size-4" />
      </Button>
      {mode === "sign-in" ? (
        <div className="flex flex-wrap justify-between gap-x-3 gap-y-1">
          <Button variant="link" className="px-0" disabled={busy || !client} onClick={() => switchMode("sign-up")}>
            Create an account
          </Button>
          <Button
            variant="link"
            className="px-0"
            disabled={busy || !client}
            onClick={() => switchMode("forgot-password")}
          >
            Forgot password?
          </Button>
        </div>
      ) : (
        mode !== "new-password" && (
          <Button variant="link" className="px-0" disabled={busy} onClick={() => switchMode("sign-in")}>
            Back to sign in
          </Button>
        )
      )}
    </form>
  );
}
