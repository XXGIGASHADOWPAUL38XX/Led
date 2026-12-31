import { useEffect, useState } from "react";
import { useBackend } from "@/api/backend-context";
import { unwrap } from "@/api/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

export function DmxOutputControls({ roomId, playerId }: { roomId: string; playerId: string | null }) {
  const { http } = useBackend();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [armed, setArmed] = useState(false);
  const [devices, setDevices] = useState<string[]>([]);
  const [device, setDevice] = useState("");
  const [error, setError] = useState("");
  const path = { roomId };
  useEffect(() => {
    let alive = true;
    async function refresh() {
      try {
        const status = await unwrap(
          http.GET("/api/v1/fixtures/rooms/{roomId}/output", {
            params: { path: { roomId } },
          }),
        );
        if (alive) {
          setArmed(Boolean(status.armed));
          if (status.error) setError(status.error);
        }
      } catch {
        if (alive) setArmed(false);
      }
    }
    void refresh();
    const timer = window.setInterval(() => void refresh(), 1000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [http, roomId]);

  async function run(operation: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await operation();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next)
          void run(async () => {
            const result = await unwrap(http.GET("/api/v1/fixtures/devices"));
            setDevices(result);
            setDevice(result[0] ?? "");
          });
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline">{armed ? "DMX armed" : "DMX output"}</Button>
      </DialogTrigger>
      <DialogContent className="w-[min(26rem,calc(100vw-2rem))] space-y-3" aria-describedby={undefined}>
        <DialogTitle>ENTTEC USB DMX</DialogTitle>
        {!armed && (
          <label className="block space-y-1 text-xs">
            <span>Output interface</span>
            <select
              className="w-full rounded-md border border-border bg-background p-2"
              value={device}
              onChange={(event) => setDevice(event.target.value)}
              disabled={busy || !devices.length}
            >
              {!devices.length && <option value="">No USB interface detected</option>}
              {devices.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
        )}
        {error && (
          <p role="alert" className="text-destructive text-xs">
            {error}
          </p>
        )}
        <Button
          disabled={busy || (!armed && !device)}
          onClick={() =>
            void run(async () => {
              const status = armed
                ? await unwrap(http.DELETE("/api/v1/fixtures/rooms/{roomId}/output", { params: { path } }))
                : await unwrap(
                    http.POST("/api/v1/fixtures/rooms/{roomId}/output", {
                      params: { path },
                      body: { device, playerId },
                    }),
                  );
              setArmed(Boolean(status.armed));
              setError(status.error ?? "");
            })
          }
        >
          {armed ? "Disarm output" : "Arm this Player"}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
