import { AudioLines, Box, CalendarRange } from "lucide-react";
import { EmailAuthForm } from "./email-auth-form";

const features = [
  { icon: AudioLines, label: "Music-reactive lighting" },
  { icon: Box, label: "3D stage previews" },
  { icon: CalendarRange, label: "Track-by-track timelines" },
];

export function SignInPage(props: Parameters<typeof EmailAuthForm>[0]) {
  return (
    <main className="min-h-dvh bg-[#080910] text-zinc-50">
      <div className="relative isolate flex min-h-dvh flex-col overflow-hidden">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_76%_62%,#21155a_0%,#0b0c1a_62%)]" />
          <img
            src={`${import.meta.env.BASE_URL}images/led-stage.jpg`}
            alt=""
            fetchPriority="high"
            className="absolute inset-0 size-full object-cover object-[66%_center] sm:object-[62%_center]"
          />
          <div className="absolute inset-0 bg-[linear-gradient(180deg,#080910_0%,#080910e8_24%,#08091084_60%,#080910_100%)] sm:bg-[linear-gradient(90deg,#080910_0%,#080910f2_19%,#080910a6_46%,#08091010_76%),linear-gradient(0deg,#080910_0%,transparent_43%,transparent_77%,#080910a6_100%)]" />
        </div>

        <div className="mx-auto flex w-full max-w-[96rem] flex-1 flex-col px-6 sm:px-10 lg:px-16">
          <header className="flex items-center pt-7 sm:pt-10">
            <div className="flex items-center gap-3 text-2xl font-bold tracking-[-0.06em]">
              <span
                aria-hidden="true"
                className="flex size-9 items-center justify-center gap-[3px] rounded-lg border border-violet-300/30 bg-violet-400/15"
              >
                <span className="h-2 w-[3px] rounded-full bg-violet-300" />
                <span className="h-4 w-[3px] rounded-full bg-violet-100" />
                <span className="h-2.5 w-[3px] rounded-full bg-violet-400" />
              </span>
              Led
            </div>
          </header>

          <section
            aria-labelledby="landing-heading"
            className="grid flex-1 items-center gap-8 py-10 sm:gap-12 sm:py-16 lg:grid-cols-[minmax(0,1fr)_minmax(20rem,25rem)]"
          >
            <div>
              <h1
                id="landing-heading"
                className="max-w-[13ch] text-[clamp(2.85rem,7.4vw,7rem)] leading-[0.94] font-semibold tracking-[-0.075em] [text-wrap:balance]"
              >
                Make the room move{" "}
                <span className="bg-linear-to-r from-[#e7d8ff] via-[#ab8eff] to-[#9ac0ff] bg-clip-text text-transparent">
                  with the music.
                </span>
              </h1>
              <p className="mt-5 max-w-[40ch] text-base leading-relaxed text-zinc-300 sm:mt-7 sm:text-lg">
                Turn your playlist into a lighting show you can see before the doors open.
              </p>
            </div>
            <EmailAuthForm {...props} />
          </section>

          <ul className="flex flex-wrap gap-x-8 gap-y-3 border-t border-white/15 py-6 sm:gap-x-12 sm:py-8">
            {features.map(({ icon: Icon, label }) => (
              <li key={label} className="flex items-center gap-2.5 text-sm text-zinc-300">
                <Icon aria-hidden="true" className="size-4 text-violet-300" />
                {label}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </main>
  );
}
