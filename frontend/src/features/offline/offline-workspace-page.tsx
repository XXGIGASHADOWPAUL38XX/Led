import { useMemo, useState } from "react";
import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { BackendProvider } from "@/api/backend-provider";
import { useBackend } from "@/api/backend-context";
import { accessToken, authenticatedFetch } from "@/api/supabase";
import { backendUrl, unwrap } from "@/api/client";
import { BackendStore } from "@/api/store";
import { useBackendStatus } from "@/api/hooks";
import { WorkspacePage } from "@/features/graph/workspace-page";
import { TemplateControls } from "@/features/templates/template-controls";
import { OfflineRunControls, type OfflineViewSnapshot } from "./offline-run-controls";
import { offlineTrackClock, type OfflineTrackSelection } from "./offline-track-playback";
import {
  OfflineFrameDataContext,
  OfflinePortDataContext,
  OfflineSegmentDataContext,
  OfflineTimelineContext,
  OfflineTrackWaveformContext,
} from "@/features/streams/offline-port-data";
import { OfflineStemContext } from "./offline-stem-controls";

export default function OfflineWorkspacePage() {
  const online = useBackend();
  const [store] = useState(
    () => new BackendStore(`${backendUrl().replace(/\/$/, "")}/offline`, authenticatedFetch, "offline", accessToken),
  );
  return (
    <BackendProvider store={store}>
      <OfflineWorkspace online={online} />
    </BackendProvider>
  );
}

function OfflineWorkspace({ online }: { online: BackendStore }) {
  const { revision } = useBackendStatus();
  const [preview, setPreview] = useState<OfflineViewSnapshot>();
  const [track, setTrack] = useState<OfflineTrackSelection>();
  const clock = useMemo(() => track && offlineTrackClock(online.sequencer, track), [online, track]);
  const waveform = useQuery({
    queryKey: ["offline-waveform", track?.roomId, track?.trackId],
    enabled: Boolean(track),
    retry: false,
    queryFn: ({ signal }) => unwrap(online.http.GET("/api/v1/offline/waveform", { params: { query: track! }, signal })),
  });
  const visible = preview?.revision === revision ? preview : undefined;
  return (
    <OfflineStemContext value={{ online, track, analysis: visible }}>
      <OfflinePortDataContext value={visible?.ports ?? {}}>
        <OfflineFrameDataContext value={visible?.frames ?? {}}>
          <OfflineSegmentDataContext value={visible?.segments ?? {}}>
            <OfflineTimelineContext value={track ? { clock, timing: visible?.timing ?? {} } : null}>
              <OfflineTrackWaveformContext
                value={{ waveform: waveform.data, loading: waveform.isFetching, error: waveform.error?.message }}
              >
                <WorkspacePage
                  templateControls={<TemplateControls />}
                  modeLink={
                    <Link to="/node/online" className="text-xs text-primary">
                      Online editor
                    </Link>
                  }
                  extraControls={<OfflineRunControls online={online} onViews={setPreview} onTrack={setTrack} />}
                />
              </OfflineTrackWaveformContext>
            </OfflineTimelineContext>
          </OfflineSegmentDataContext>
        </OfflineFrameDataContext>
      </OfflinePortDataContext>
    </OfflineStemContext>
  );
}
