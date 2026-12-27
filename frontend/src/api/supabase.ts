import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_LED_SUPABASE_URL;
const key = import.meta.env.VITE_LED_SUPABASE_PUBLISHABLE_KEY;

export const supabase =
  url && key ? createClient(url, key, { auth: { flowType: "pkce", detectSessionInUrl: false } }) : null;

export async function accessToken() {
  const { data } = (await supabase?.auth.getSession()) ?? { data: { session: null } };
  if (!data.session) throw new Error("Sign in to Led again.");
  return data.session.access_token;
}

export const authenticatedFetch: typeof fetch = async (input, init) => {
  const request = new Request(input, init);
  request.headers.set("Authorization", `Bearer ${await accessToken()}`);
  return fetch(request);
};
