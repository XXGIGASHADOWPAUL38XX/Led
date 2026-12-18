from backend.nodes.online.buffer.buffer_node import BufferNode
from .stream_player_node import StreamPlayerNode


def is_stream_input(source):
    owner = source.node
    return ((isinstance(owner, BufferNode) and source is owner.data) or
            (isinstance(owner, StreamPlayerNode) and source is owner.chunk))


def stream_player_for_output(source):
    """Follow rolling buffers back to the Stream Player that supplied their samples."""
    while source is not None:
        owner = source.node
        if isinstance(owner, StreamPlayerNode) and source is owner.chunk:
            return owner
        if isinstance(owner, BufferNode) and source is owner.data:
            source = owner.indata._value_source
        elif (owner.nodeName in {'HSTasNetStem', 'VoiceIsolator'} and source is owner.data
                or owner.nodeName == 'MusicStems' and source in owner.outputs.values()):
            source = owner.audio._value_source
        else:
            return None
    return None
