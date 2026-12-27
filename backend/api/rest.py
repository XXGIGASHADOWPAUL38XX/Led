"""HTTP resources for graph editing; each route runs the same validated command as its WebSocket twin."""
from typing import Any
from urllib.parse import quote

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse, Response

from .protocol import decode, from_json, to_json
from .router import REFUSALS
from .schemas import (Command, Connection, ConnectionAdd, Finite, GenerationState, Graph, GraphLoad, GraphMove, GraphPaste,
                      GraphState, JevGenerate, Model, NodeAdd, NodeDescriptor, NodeIds, PlayerResults, PlayerState, TemplateEntry, NodeAsset, SubgraphDefinition, OutputTransforms, TransformGroups)


class Revision(Model):
    revision: int


class NodeCreated(Model):
    nodeId: str


class Copied(Model):
    graph: Graph


class Pasted(Model):
    nodeIds: list[str]


class NodeParameters(Command):
    parameters: dict[str, Any]
    transforms: OutputTransforms | None = None
    transformGroups: TransformGroups | None = None


class SubgraphBody(Command):
    previous: SubgraphDefinition | None = None
    subgraph: SubgraphDefinition
    configureChild: str | None = None
    connect: ConnectionAdd | None = None
    disconnect: str | None = None


class TrackChoice(Command):
    trackId: str | None = None


class Track(Command):
    trackId: str


class Seek(Command):
    position: Finite


class Loading(Model):
    loading: bool


def routes(server, *, offline=False):
    api = APIRouter(prefix="/api/v1")

    @api.get('/templates', response_model=list[TemplateEntry])
    async def templates():
        return server.templates.entries()

    @api.post('/templates', response_model=TemplateEntry)
    async def save_template(body: NodeAsset):
        return await persist_template(body)

    @api.put('/templates/{templateId}', response_model=TemplateEntry)
    async def overwrite_template(templateId: str, body: NodeAsset):
        try:
            metadata = NodeAsset.model_validate(decode(server.templates.read(templateId))['payload']).metadata
        except (KeyError, FileNotFoundError):
            raise HTTPException(404, 'Unknown node template') from None
        except ValueError as error:
            raise HTTPException(422, str(error)) from None
        if body.metadata.roomId != metadata.roomId:
            raise HTTPException(422, 'The template belongs to a different room')
        return await persist_template(body.model_copy(update={'metadata': metadata}), templateId)

    async def persist_template(body, template_id=None):
        try:
            payload = from_json(body.model_dump())
            if offline:
                from backend.nodes.offline.runtime import graph_runtime, run
                if body.metadata.roomId is not None:
                    raise ValueError('Offline graphs do not belong to a room')
                graph = Graph.model_validate(payload['graph'])
                if template_id is None:
                    run(graph)
                else:
                    # The editor can save a draft with incomplete analysis wiring.
                    with graph_runtime(graph, None, None):
                        pass
            else:
                if body.metadata.roomId not in server.runtime.room_bindings:
                    raise ValueError('Choose a room before saving a node template')
                payload['graph'] = server.runtime.room_bindings[body.metadata.roomId].normalize(payload['graph'])
                from .sequencer.offline_requirements import record_requirements
                runtime = server.runtime
                ports = runtime.offline_outputs if runtime.room_binding and runtime.room_binding.id == body.metadata.roomId else ()
                record_requirements(payload['graph'], ports)
            ids = {node['id'] for node in payload['graph']['nodes']}
            payload['ui'] = {key: value for key, value in payload['ui'].items() if key in ids}
            asset = NodeAsset.model_validate(payload)
            if template_id is None:
                entry = server.templates.save(asset)
            else:
                server.templates.write(template_id, asset)
                entry = TemplateEntry(id=template_id, metadata=asset.metadata)
        except (ValueError, KeyError, TypeError) as error:
            raise HTTPException(422, str(error)) from None
        from .protocol import event
        await server.broadcast(event('templates.changed', {}, server.runtime.revision))
        return entry

    @api.get('/templates/by-name/{name}', response_class=Response,
             responses={200: {'content': {'application/octet-stream': {'schema': {'type': 'string', 'format': 'binary'}}}}})
    async def template_by_name(name: str):
        try:
            entry = server.templates.by_name(name)
        except ValueError as error:
            raise HTTPException(422, str(error)) from None
        if entry is None:
            raise HTTPException(404, 'Unknown node template')
        return Response(server.templates.read(entry.id), media_type='application/octet-stream',
                        headers={'X-Template-Id': quote(entry.id, safe='')})

    @api.get('/templates/{templateId}', response_class=Response,
             responses={200: {'content': {'application/octet-stream': {'schema': {'type': 'string', 'format': 'binary'}}}}})
    async def template(templateId: str):
        try:
            data = server.templates.read(templateId)
        except (KeyError, FileNotFoundError):
            raise HTTPException(status_code=404, detail='Unknown template') from None
        except ValueError as error:
            raise HTTPException(status_code=422, detail=str(error)) from None
        return Response(data, media_type='application/octet-stream')

    async def command(request: Request, kind, payload=None, status_code=200):
        """Run a command for this browser tab; X-History-Group makes one gesture undo as one step."""
        group = request.headers.get("x-history-group")
        payload = {**from_json(payload or {}), **({"historyGroup": int(group)} if group else {})}
        origin = request.headers.get("x-client-id", request.client.host)
        try:
            result = await server.router.execute(origin, kind, payload)
        except REFUSALS as error:
            return JSONResponse({"detail": str(error)}, status_code=422)
        # The revision this command produced: clients wait for it on the WebSocket before trusting the result.
        return JSONResponse(to_json(result), status_code=status_code,
                            headers={"X-Revision": str(server.runtime.revision)})

    @api.get("/graph", response_model=GraphState)
    async def get_graph():
        return JSONResponse(to_json({**server.runtime.snapshot(), "revision": server.runtime.revision}))

    @api.put("/graph", response_model=Revision)
    async def load_graph(request: Request, body: GraphLoad):
        return await command(request, "graph.load", body.model_dump(by_alias=True))

    @api.post("/graph/undo")
    async def undo(request: Request) -> Any:
        return await command(request, "graph.undo")

    @api.post("/graph/map-group", response_model=Revision)
    async def group_nodes(request: Request, body: NodeIds):
        return await command(request, "subgraph.group", body.model_dump())

    @api.post("/graph/copy", response_model=Copied)
    async def copy_nodes(request: Request, body: NodeIds):
        return await command(request, "graph.copy", body.model_dump())

    @api.post("/graph/paste", response_model=Pasted)
    async def paste_nodes(request: Request, body: GraphPaste):
        return await command(request, "graph.paste", body.model_dump())

    @api.patch("/graph/positions")
    async def move_nodes(request: Request, body: GraphMove) -> Any:
        return await command(request, "graph.move", body.model_dump())

    @api.get("/node-types/{nodeType}", response_model=NodeDescriptor)
    async def describe_node_type(request: Request, nodeType: str):
        return await command(request, "node.describe", {"nodeType": nodeType})

    @api.post("/nodes", response_model=NodeCreated)
    async def add_node(request: Request, body: NodeAdd):
        return await command(request, "node.add", body.model_dump())

    @api.delete("/nodes/{nodeId:path}", response_model=Revision)
    async def remove_node(request: Request, nodeId: str):
        return await command(request, "node.remove", {"nodeId": nodeId})

    @api.put("/nodes/{nodeId:path}/parameters", response_model=Revision)
    async def configure_node(request: Request, nodeId: str, body: NodeParameters):
        return await command(request, "node.configure", {**body.model_dump(), "nodeId": nodeId})

    @api.put("/nodes/{nodeId:path}/subgraph", response_model=Revision)
    async def update_subgraph(request: Request, nodeId: str, body: SubgraphBody):
        return await command(request, "subgraph.update", {**body.model_dump(), "nodeId": nodeId})

    @api.post("/nodes/{nodeId:path}/start")
    async def start_node(request: Request, nodeId: str) -> None:
        return await command(request, "node.start", {"nodeId": nodeId})

    @api.post("/nodes/{nodeId:path}/stop")
    async def stop_node(request: Request, nodeId: str) -> None:
        return await command(request, "node.stop", {"nodeId": nodeId})

    @api.post("/nodes/{nodeId:path}/recalibrate", response_model=NodeCreated)
    async def recalibrate_node(request: Request, nodeId: str):
        return await command(request, "node.recalibrate", {"nodeId": nodeId})

    @api.post("/connections", response_model=Connection)
    async def add_connection(request: Request, body: ConnectionAdd):
        return await command(request, "connection.add", body.model_dump())

    @api.delete("/connections/{connectionId}", response_model=Revision)
    async def remove_connection(request: Request, connectionId: str):
        return await command(request, "connection.remove", {"connectionId": connectionId})

    @api.post("/players/{nodeId}/play", response_model=PlayerState | Loading)
    async def play(request: Request, nodeId: str, body: TrackChoice):
        return await command(request, "player.play", {**body.model_dump(exclude_unset=True), "nodeId": nodeId})

    @api.post("/players/{nodeId}/pause", response_model=PlayerState)
    async def pause(request: Request, nodeId: str):
        return await command(request, "player.pause", {"nodeId": nodeId})

    @api.post("/players/{nodeId}/seek", response_model=PlayerState)
    async def seek(request: Request, nodeId: str, body: Seek):
        return await command(request, "player.seek", {"position": body.position, "nodeId": nodeId})

    @api.get("/players/{nodeId}/search", response_model=PlayerResults)
    async def search(request: Request, nodeId: str, query: str):
        return await command(request, "player.search", {"nodeId": nodeId, "query": query})

    @api.post("/players/{nodeId}/playlist", response_model=Loading)
    async def queue_track(request: Request, nodeId: str, body: Track):
        return await command(request, "playlist.add", {"trackId": body.trackId, "nodeId": nodeId})

    @api.delete("/players/{nodeId}/playlist", response_model=PlayerState)
    async def unqueue_track(request: Request, nodeId: str, trackId: str):
        return await command(request, "playlist.remove", {"trackId": trackId, "nodeId": nodeId})

    @api.post("/generations", response_model=GenerationState, status_code=202)
    async def generate(request: Request, body: JevGenerate):
        # Accepted, not done: progress, the preview and the result arrive as jev.* WebSocket events.
        return await command(request, "jev.generate", body.model_dump(), status_code=202)

    @api.delete("/generations/current", response_model=GenerationState)
    async def cancel_generation(request: Request):
        return await command(request, "jev.cancel")

    return api
