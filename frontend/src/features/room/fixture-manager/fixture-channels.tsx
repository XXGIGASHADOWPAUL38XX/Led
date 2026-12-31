import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useBackend } from "@/api/backend-context";
import { unwrap } from "@/api/client";
import { Button } from "@/components/ui/button";

export function FixtureChannels({ roomId, fixtureId }: { roomId: string; fixtureId: string }) {
  const { http } = useBackend();
  const [open, setOpen] = useState(false);
  const channels = useQuery({
    queryKey: ["fixture-dmx", roomId, fixtureId],
    queryFn: ({ signal }) =>
      unwrap(
        http.GET("/api/v1/rooms/{roomId}/rig/fixtures/{fixtureId}/channels", {
          params: { path: { roomId, fixtureId } },
          signal,
        }),
      ),
    enabled: open,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
  const data = channels.data;
  return (
    <div className="space-y-2">
      <Button size="sm" variant="ghost" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? "Hide DMX values" : "Inspect DMX values"}
      </Button>
      {open &&
        (channels.isFetching ? (
          <p role="status">Reading DMX values…</p>
        ) : channels.error ? (
          <p role="alert">{channels.error.message}</p>
        ) : (
          data && (
            <div className="max-h-44 overflow-auto rounded border">
              <table className="w-full text-center tabular-nums">
                <caption className="p-1 text-muted-foreground">Universe {data.universe}</caption>
                <thead className="bg-card">
                  <tr>
                    <th scope="col">Address</th>
                    <th scope="col">Default</th>
                    <th scope="col">Idle</th>
                  </tr>
                </thead>
                <tbody>
                  {data.defaults.map((value, index) => (
                    <tr key={index}>
                      <td>{data.address + index}</td>
                      <td>{value}</td>
                      <td>{data.idle[index]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ))}
    </div>
  );
}
