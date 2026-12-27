import { useState } from "react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/api/supabase";

export function SignOutButton() {
  const [error, setError] = useState("");
  return (
    <>
      <Button
        variant="ghost"
        onClick={async () => {
          const { error } = (await supabase?.auth.signOut({ scope: "local" })) ?? { error: null };
          if (error) setError(error.message);
        }}
      >
        Sign out
      </Button>
      {error && (
        <span role="alert" className="text-destructive text-xs">
          {error}
        </span>
      )}
    </>
  );
}
