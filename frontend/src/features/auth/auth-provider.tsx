import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BackendProvider } from "@/api/backend-provider";
import { backendUrl } from "@/api/client";
import { BackendStore } from "@/api/store";
import { accessToken, authenticatedFetch, supabase } from "@/api/supabase";
import { authCallback, passwordCallback, returnToKey } from "./email-auth-form";
import { SignInPage } from "./sign-in-page";

function UserWorkspace({ children }: { children: ReactNode }) {
  const [query] = useState(() => new QueryClient());
  const [store] = useState(() => new BackendStore(backendUrl(), authenticatedFetch, "online", accessToken));
  return (
    <QueryClientProvider client={query}>
      <BackendProvider store={store}>{children}</BackendProvider>
    </QueryClientProvider>
  );
}

function returnToApp() {
  const saved = sessionStorage.getItem(returnToKey);
  sessionStorage.removeItem(returnToKey);
  const target = saved ? new URL(saved, window.location.origin) : null;
  const destination =
    target?.origin === window.location.origin &&
    target.pathname !== authCallback &&
    target.pathname !== passwordCallback
      ? target.pathname + target.search + target.hash
      : "/player";
  window.history.replaceState(null, "", destination);
}

type Exchange = ReturnType<NonNullable<typeof supabase>["auth"]["exchangeCodeForSession"]>;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null | undefined>();
  const [error, setError] = useState("");
  const [recovering, setRecovering] = useState(false);
  const [callbackPending, setCallbackPending] = useState(
    () => window.location.pathname === authCallback || window.location.pathname === passwordCallback,
  );
  const exchange = useRef<Exchange | null>(null);
  const recoveryVerified = useRef(false);

  useEffect(() => {
    if (!supabase) return;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY") recoveryVerified.current = true;
      setSession(session);
    });
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!supabase || !callbackPending) return;
    let active = true;
    const recoveryLink = window.location.pathname === passwordCallback;
    const params = new URLSearchParams(window.location.search);
    const code = params.get("code");
    function fail() {
      if (!active) return;
      returnToApp();
      setError("This email link could not be verified. Request a new link and open it in this browser.");
      setCallbackPending(false);
    }
    void (async () => {
      if (!code || !supabase || params.has("error")) {
        fail();
        return;
      }
      try {
        exchange.current ??= supabase.auth.exchangeCodeForSession(code);
        const { data, error } = await exchange.current;
        if (!active) return;
        if (error || !data.session || (recoveryLink && !recoveryVerified.current)) {
          fail();
          return;
        }
        setSession(data.session);
        if (recoveryLink) {
          window.history.replaceState(null, "", passwordCallback);
          setRecovering(true);
        } else {
          returnToApp();
        }
        setCallbackPending(false);
      } catch {
        fail();
      }
    })();
    return () => {
      active = false;
    };
  }, [callbackPending]);

  if (!supabase) return <SignInPage message="Configure the Supabase project URL and publishable key to sign in." />;
  if (session === undefined || callbackPending) {
    return (
      <p role="status" className="p-6">
        Signing in…
      </p>
    );
  }
  if (!session) return <SignInPage message={error} />;
  if (recovering) {
    return (
      <SignInPage
        recovering
        onPasswordUpdated={() => {
          returnToApp();
          setRecovering(false);
        }}
      />
    );
  }
  return <UserWorkspace key={session.user.id}>{children}</UserWorkspace>;
}
