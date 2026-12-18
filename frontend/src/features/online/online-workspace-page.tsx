import { Link } from "react-router";
import { WorkspacePage } from "@/features/graph/workspace-page";
import { TemplateControls } from "@/features/templates/template-controls";
import { useRoomCatalog } from "@/features/room/use-room-catalog";

export default function OnlineWorkspacePage() {
  const rooms = useRoomCatalog();
  return (
    <WorkspacePage
      templateControls={<TemplateControls rooms={rooms.data ?? []} />}
      modeLink={
        <Link to="/node/offline" className="text-xs text-primary">
          Offline editor
        </Link>
      }
    />
  );
}
