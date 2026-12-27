"""Route handlers translate API commands into main-thread runtime operations."""
import asyncio
from copy import deepcopy
from uuid import uuid4
from backend.transforms.remap import PREFIX as REMAP_PREFIX

from .protocol import encode, event
from .clipboard import copy_nodes, paste_nodes
from .patch import diff
from .subgraphs import group_selection
from .schemas import SubgraphDefinition


class Handlers:
    def __init__(self, runtime, broadcast, players=None, activate_room=None):
        self.runtime, self.broadcast = runtime, broadcast
        self.players = players if players is not None else lambda: runtime.players
        self.activate_room = activate_room
        # Each client may only queue tracks its own last search returned: (origin, player id) -> entries.
        self.search_results = {}

    async def _apply(self, rebuild, replace=False):
        """Rebuild the graph and tell every client: a snapshot for a fresh graph, a patch for an edit."""
        before, base = (None, None) if replace else (self.runtime.snapshot(), self.runtime.revision)
        after = rebuild()
        message = ("graph.snapshot", after) if replace else ("graph.patch", diff(before, after, base))
        await self.broadcast(event(*message, self.runtime.revision))
        return {"revision": self.runtime.revision}

    async def _load(self, graph, replace=False):
        return await self._apply(lambda: self.runtime.load(graph, replace=replace), replace)

    async def graph_copy(self, session, payload):
        return {"graph": copy_nodes(self.runtime, payload['nodeIds'])}

    async def graph_paste(self, session, payload):
        copied, names = paste_nodes(payload['graph'], self.runtime.nodes, payload['position'])
        graph = {key: [*self.runtime.graph[key], *copied[key]] for key in ('nodes', 'connections')}
        await self._load(graph)
        return {"nodeIds": list(names.values())}

    async def graph_load(self, session, payload):
        room_id, player_id = payload["roomId"], payload["playerId"]
        room_only = payload["roomOnly"]
        if (room_only and player_id is not None) or (player_id is not None and room_id is None):
            raise ValueError("Choose either a player or a room-only template")

        def rebuild():
            previous = self.runtime.workspace_player_id, self.runtime.workspace_room_only
            if self.activate_room is not None and room_id is not None and not room_only:
                self.activate_room(room_id, player_id)
            self.runtime.workspace_player_id = player_id
            self.runtime.workspace_room_only = room_only
            try:
                load = self.runtime.load_template if "connects" in payload["graph"] else self.runtime.load
                return load(payload["graph"], replace=True, room_id=room_id)
            except BaseException:
                self.runtime.workspace_player_id, self.runtime.workspace_room_only = previous
                raise

        return await self._apply(rebuild, replace=True)

    async def node_add(self, session, payload):
        node_type = payload["nodeType"]
        canonical_type = self.runtime.catalog.aliases.get(node_type, node_type)
        if self.runtime.catalog.classes[canonical_type].room_only:
            raise ValueError("Add this fixture in /room")
        graph = deepcopy(self.runtime.graph)
        node_id = payload["nodeId"] or payload["nodeType"]
        if payload["nodeId"] is None:
            suffix = 2
            while node_id in self.runtime.nodes:
                node_id = f"{payload['nodeType']} {suffix}"
                suffix += 1
        graph["nodes"].append({"id": node_id, "type": payload["nodeType"], "position": payload["position"], "parameters": payload["parameters"]})
        graph["connections"].extend(payload["connections"])
        await self._load(graph)
        return {"nodeId": node_id}

    async def graph_restore(self, session, payload):
        graph = payload["graph"]
        binding = self.runtime.room_binding
        if binding is not None:
            graph = binding.normalize(graph)
        return await self._load(graph)

    async def node_describe(self, session, payload):
        cls = self.runtime.catalog.classes[payload["nodeType"]]
        node = next(node for node in self.runtime.catalog.prototypes[1:] if type(node) is cls)
        descriptor = self.runtime.describe(node)
        for element in descriptor["elements"]:
            if element["kind"] == "sequence" and any(source not in self.runtime.nodes for source in self.runtime._references(element["value"])):
                element["value"] = []
        return descriptor

    async def node_remove(self, session, payload):
        node_id = payload["nodeId"]
        if node_id not in self.runtime.nodes:
            raise ValueError("Unknown node")
        graph = deepcopy(self.runtime.graph)
        # Never leave hidden constructor references pointing at a removed node.
        if any(node_id in self.runtime._references(item.get("parameters", {})) for item in graph["nodes"] if item["id"] != node_id):
            raise ValueError("Clear references to this node before removing it")
        graph["nodes"] = [item for item in graph["nodes"] if item["id"] != node_id]
        graph["connections"] = [edge for edge in graph["connections"] if node_id not in (edge["source"]["nodeId"], edge["target"]["nodeId"])]
        return await self._load(graph)

    async def node_configure(self, session, payload):
        return await self._apply(lambda: self.runtime.configure(
            payload["nodeId"], payload["parameters"], payload.get("transforms"), payload.get("transformGroups")))

    async def subgraph_update(self, session, payload):
        graph = deepcopy(self.runtime.graph)
        spec = next((node for node in graph["nodes"] if node["id"] == payload["nodeId"]), None)
        if spec is None or spec["type"] != "MapSubgraph":
            raise ValueError("Choose an existing map group.")
        current = spec.get("subgraph")
        if current is not None:
            current = SubgraphDefinition.model_validate(current).model_dump()
        if encode(current) != encode(payload["previous"]):
            raise ValueError("The map group changed. Retry with its current graph.")
        updated = payload["subgraph"]
        child_graph = updated["graph"]
        if payload["configureChild"] or payload["connect"] or payload["disconnect"]:
            child_runtime = self.runtime.nodes[spec["id"]].editing_runtime()
            if payload["configureChild"]:
                node_id = payload["configureChild"]
                child = next(node for node in child_graph["nodes"] if node["id"] == node_id)
                child_runtime.nodes[node_id].configure_graph(child_graph, child["parameters"])
            if payload["connect"]:
                self._connect(child_runtime, child_graph, payload["connect"])
            if payload["disconnect"]:
                self._disconnect(child_graph, {payload["disconnect"]}, runtime=child_runtime)
        spec["subgraph"] = updated
        return await self._load(graph)

    async def subgraph_group(self, session, payload):
        return await self._load(group_selection(self.runtime.graph, payload["nodeIds"]))

    async def node_start(self, session, payload):
        node = self.runtime.nodes[payload["nodeId"]]
        if self.runtime.room_stream(node):
            raise ValueError("Use the room player's transport to play music")
        if node.nodeName not in {"StreamMic", "StreamPlayer"}:
            raise ValueError("This node has no manual stream lifecycle")
        node.start()

    async def node_recalibrate(self, session, payload):
        self.runtime.nodes[payload['nodeId']].recalibrate()
        return {'nodeId': payload['nodeId']}

    async def node_stop(self, session, payload):
        node = self.runtime.nodes[payload["nodeId"]]
        if self.runtime.room_stream(node):
            raise ValueError("Use the room player's transport to stop music")
        if node.nodeName not in {"StreamMic", "StreamPlayer"}:
            raise ValueError("This node has no manual stream lifecycle")
        node.stop()

    async def graph_move(self, session, payload):
        positions = payload["positions"]
        nodes = {node["id"]: node for node in self.runtime.graph["nodes"]}
        if not positions.keys() <= nodes.keys():
            raise ValueError("Unknown node")
        if any(self.runtime.room_owns(node_id) for node_id in positions):
            raise ValueError("Room nodes have fixed positions")
        for node_id, position in positions.items():
            nodes[node_id]["position"] = position
        self.runtime.revision += 1
        await self.broadcast(event("state.update", {"positions": positions}, self.runtime.revision))
        return payload

    async def connection_add(self, session, payload):
        graph = deepcopy(self.runtime.graph)
        edge = self._connect(self.runtime, graph, payload)
        await self._load(graph)
        return edge

    def _connect(self, runtime, graph, payload):
        edge = {"id": payload["connectionId"] or str(uuid4()), "source": payload["source"], "target": payload["target"]}
        self._disconnect(graph, {existing["id"] for existing in graph["connections"] if existing["id"] == edge["id"] or existing["target"] == edge["target"]}, edge["target"], runtime=runtime)
        target = edge["target"]
        node = runtime.nodes[target["nodeId"]]
        spec = next(item for item in graph["nodes"] if item["id"] == target["nodeId"])
        renamed = {}
        if not target["element"].startswith(REMAP_PREFIX):
            target["element"], renamed = node.connect_input(target["element"], edge["source"], spec.setdefault("parameters", {}))
        for existing in graph["connections"]:
            source = existing["source"]
            if source["nodeId"] == target["nodeId"] and source["element"] in renamed:
                source["element"] = renamed[source["element"]]
        graph["connections"] = [existing for existing in graph["connections"] if existing["target"] != target]
        graph["connections"].append(edge)
        return edge

    async def connection_remove(self, session, payload):
        graph = deepcopy(self.runtime.graph)
        if not any(edge["id"] == payload["connectionId"] for edge in graph["connections"]):
            raise ValueError("Unknown connection")
        self._disconnect(graph, {payload["connectionId"]})
        return await self._load(graph)

    def _disconnect(self, graph, connection_ids, keep_target=None, *, runtime=None):
        runtime = self.runtime if runtime is None else runtime
        nodes = {node["id"]: node for node in graph["nodes"]}
        removed_outputs = set()
        for edge in graph["connections"]:
            if (edge["id"] not in connection_ids or edge["target"] == keep_target
                    or edge["target"]["element"].startswith(REMAP_PREFIX)):
                continue
            parameters = nodes[edge["target"]["nodeId"]].setdefault("parameters", {})
            node = runtime.nodes[edge["target"]["nodeId"]]
            removed_outputs.update((node.name(), name) for name in node.disconnect_input(edge["target"]["element"], parameters))
        downstream = {edge["id"] for edge in graph["connections"] if (edge["source"]["nodeId"], edge["source"]["element"]) in removed_outputs}
        if downstream:
            self._disconnect(graph, downstream, keep_target, runtime=runtime)
        graph["connections"] = [edge for edge in graph["connections"] if edge["id"] not in connection_ids]

    async def element_set(self, session, payload):
        node_id, name = payload["nodeId"], payload["element"]
        if name in self.runtime.nodes[node_id].shape_modes:
            return await self._apply(lambda: self.runtime.configure(node_id, {name: payload["value"]}))
        result = self.runtime.set_element(payload["nodeId"], payload["element"], payload["value"])
        await self.broadcast(event("state.update", {**result, "node": self.runtime.describe(self.runtime.nodes[payload["nodeId"]])}, self.runtime.revision))
        return result

    async def streams_update(self, session, payload):
        added = {(item["nodeId"], item["element"]) for item in payload["add"]}
        for node_id, name in added:
            if self.runtime.nodes[node_id].stream_element(name) is None:
                raise ValueError("Only graph ports may be streamed")
        session.subscriptions = (session.subscriptions | added) - {(item["nodeId"], item["element"]) for item in payload["remove"]}
        return {"streams": len(session.subscriptions)}

    async def frame_ack(self, session, payload):
        if payload["sequence"] == session.in_flight:
            session.in_flight = None

    def _player(self, payload):
        node = self.players()[payload["nodeId"]]
        return node

    @staticmethod
    def _track_id(entry):
        return str(entry.get("webpage_url") or entry.get("url") or entry.get("id"))

    def player_state(self, node):
        with node._data_lock:
            tracks = [{"id": self._track_id(entry), **node._entry_metadata(entry), "duration": node.track_duration(index), "loaded": node._tracks[index] is not None,
                       "downloadState": "ready" if node._tracks[index] is not None else entry.get("_download_state", "queued")}
                      for index, entry in enumerate(node._entries)]
            index = node._current_track_index
        return {"nodeId": node.name(), "tracks": tracks, "loading": node.loading,
                "activeTrackId": tracks[index]["id"] if 0 <= index < len(tracks) else None,
                "playing": node._is_playing, "position": max(0.0, node._current_position()) if index >= 0 else 0.0,
                "duration": node.track_duration(index) if 0 <= index < len(tracks) else 0.0}

    async def _player_update(self, node):
        state = self.player_state(node)
        await self.broadcast(event("player.update", state, self.runtime.revision))
        return state

    async def player_play(self, session, payload):
        node = self._player(payload)
        if not node._entries:
            node.start()
            return {"loading": True}
        first_ready = next((index for index, track in enumerate(node._tracks) if track is not None), 0)
        index = next((index for index, entry in enumerate(node._entries) if self._track_id(entry) == payload["trackId"]), first_ready)
        if payload["trackId"] is not None and self._track_id(node._entries[index]) != payload["trackId"]:
            raise ValueError("Unknown track")
        if node._tracks[index] is None:
            raise ValueError("Track is still loading")
        node.on_play_requested(index)
        return await self._player_update(node)

    async def player_pause(self, session, payload):
        node = self._player(payload)
        if node._current_track_index >= 0:
            node.on_pause_requested(node._current_track_index)
        return await self._player_update(node)

    async def player_seek(self, session, payload):
        node = self._player(payload)
        index = node._current_track_index
        seconds = payload["position"]
        if index < 0 or node._tracks[index] is None:
            raise ValueError("Select a loaded track and a finite seek position")
        audio, rate = node._tracks[index]
        duration = len(audio) / rate
        node.on_seek_requested(index, max(0, min(1, seconds / duration)) if duration else 0)
        return await self._player_update(node)

    async def player_search(self, session, payload):
        from backend.nodes.online.playlist_player.soundcloud.api import search_tracks
        node = self._player(payload)
        results = await asyncio.to_thread(search_tracks, payload["query"], node._ydl_opts(), 10)
        if self.players().get(payload["nodeId"]) is not node:
            raise ValueError("Playlist changed during search")
        results = results or []
        self.search_results[session, node.name()] = results
        tracks = [{"id": self._track_id(entry), "title": entry.get("title", ""), "artist": entry.get("uploader", ""), "duration": entry.get("duration") or 0}
                  for entry in results]
        return {"nodeId": node.name(), "query": payload["query"], "tracks": tracks}

    async def playlist_add(self, session, payload):
        node = self._player(payload)
        track_id = payload["trackId"]
        if any(self._track_id(entry) == track_id for entry in node._entries):
            raise ValueError("Track already queued")
        track = next((entry for entry in self.search_results.get((session, node.name()), []) if self._track_id(entry) == track_id), None)
        if track is None:
            raise ValueError("Choose a track returned by search")
        node.add_music(track)
        return {"loading": True}

    async def playlist_remove(self, session, payload):
        node = self._player(payload)
        index = next((at for at, entry in enumerate(node._entries) if self._track_id(entry) == payload["trackId"]), None)
        if index is None:
            raise ValueError("Unknown track")
        if index == node._current_track_index:
            node.on_pause_requested(index)
            node._current_track_index = -1
        elif index < node._current_track_index:
            node._current_track_index -= 1
        node.remove_music(index)
        return await self._player_update(node)
