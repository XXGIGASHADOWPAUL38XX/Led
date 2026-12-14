import unittest
from copy import deepcopy
import numpy as np
from pydantic import ValidationError
from backend.api.runtime import Runtime
from backend.api.templates import TemplateLibrary
from backend.api.sequencer.engine import Sequencer
from backend.api.sequencer.models import ShowControl, ShowProject, ShowTemplateImport


class SequencerTests(unittest.TestCase):
    def setUp(self):
        self.now = 10.0
        self.runtime = Runtime(preview=True)
        self.runtime.load({'nodes': [{'id': 'music', 'type': 'SCPlaylistPlayer', 'parameters': {'playlist_url': ''}}], 'connections': []})
        player = self.runtime.players['music']
        player._entries = [{'url': 'https://soundcloud.com/test/song', 'duration': 2}]
        player._tracks = [(np.ones((88200, 2), dtype=np.float32) * .2, 44100)]
        player._seek_ratios = [0]
        self.show = Sequencer(self.runtime, TemplateLibrary(), clock=lambda: self.now)
        self.show.import_playlist('music', 0)
        self.show.import_template(ShowTemplateImport(baseRevision=1, name='green', graph={'nodes': [
            {'id': 'led', 'type': 'LedsNode', 'parameters': {'number_points': 3, 'data': [1, 1, 1], 'brushes': [[0, 255, 0, 255]] * 3}},
        ], 'connections': []}))
        project = self.show.project.model_dump()
        project['rooms'] = [{'id': 'default', 'name': 'Main', 'fixtures': [{'id': 'main-strip', 'name': 'Strip', 'numberPoints': 3}]},
                            {'id': 'other', 'name': 'Other', 'fixtures': [{'id': 'other-strip', 'name': 'Strip', 'numberPoints': 3}]}]
        track, template = project['tracks'][0]['id'], project['templates'][0]['id']
        project['clips'] = [
            {'id': 'a', 'roomId': 'default', 'occurrenceId': track, 'templateId': template, 'startMs': 0, 'endMs': 1000, 'bindings': {'led': 'main-strip'}},
            {'id': 'b', 'roomId': 'other', 'occurrenceId': track, 'templateId': template, 'startMs': 500, 'endMs': 1500, 'bindings': {'led': 'other-strip'}},
        ]
        self.show.replace(ShowProject.model_validate(project), 2)

    def tearDown(self):
        self.show.close()
        self.runtime.close()

    def test_rooms_are_isolated_and_boundaries_and_gaps_are_half_open(self):
        self.assertIsNot(self.show.rooms['default'].runtime, self.show.rooms['other'].runtime)
        self.assertEqual(self.show.rooms['default'].clip_id, 'a')
        self.assertIsNone(self.show.rooms['other'].clip_id)
        self.show.control(ShowControl(action='seek', positionMs=750))
        frames = self.show.frame({'default', 'other'})['rooms']
        self.assertEqual([room['activeClipId'] for room in frames], ['a', 'b'])
        np.testing.assert_array_equal(frames[0]['values'][0]['brushes'], [[0, 255, 0, 255]] * 3)
        self.show.control(ShowControl(action='seek', positionMs=1000))
        frames = self.show.frame({'default', 'other'})['rooms']
        self.assertIsNone(frames[0]['activeClipId'])
        self.assertEqual(frames[1]['activeClipId'], 'b')
        self.assertFalse(frames[0]['values'][0]['data'].any())
        self.assertEqual(set(self.runtime.nodes), {'music'})

    def test_shared_clock_pause_seek_and_volume_do_not_change_analysis_gain(self):
        self.show.control(ShowControl(action='play'))
        self.now += .75
        self.show.tick()
        self.assertEqual(self.show.transport()['positionMs'], 750)
        self.assertTrue(self.show.playing)
        self.show.control(ShowControl(action='pause'))
        self.now += 1
        self.assertEqual(self.show.transport()['positionMs'], 750)
        self.show.control(ShowControl(action='volume', volume=.2))
        self.assertEqual(self.show.volume, .2)
        np.testing.assert_array_equal(self.show.audio(self.show.project.tracks[0])[0], .2 * np.ones((88200, 2), dtype=np.float32))
        self.show.control(ShowControl(action='stop'))
        self.assertEqual(self.show.transport()['positionMs'], 0)

    def test_repeated_music_occurrences_reorder_without_changing_relative_clip_times(self):
        project = self.show.project.model_dump()
        repeated = {**project['tracks'][0], 'id': 'repeat'}
        project['tracks'] = [repeated, project['tracks'][0]]
        self.show.replace(ShowProject.model_validate(project), self.show.revision)
        self.show.control(ShowControl(action='seek', positionMs=2500))
        self.assertEqual(self.show.rooms['default'].clip_id, 'a')
        self.assertEqual(self.show.project.clips[0].startMs, 0)

    def test_invalid_schedule_versions_and_fixture_bindings_do_not_replace_project(self):
        project = self.show.project.model_dump()
        for change in ({'endMs': 3000}, {'startMs': 1000, 'endMs': 1000}, {'bindings': {'led': 'missing'}}):
            candidate = deepcopy(project)
            candidate['clips'][0].update(change)
            with self.assertRaises(ValidationError):
                ShowProject.model_validate(candidate)
        candidate = deepcopy(project)
        candidate['clips'].append({**candidate['clips'][0], 'id': 'overlap'})
        with self.assertRaises(ValidationError):
            ShowProject.model_validate(candidate)
        with self.assertRaises(ValueError):
            self.show.replace(self.show.project, 0)
        candidate = deepcopy(project)
        candidate['templates'][0]['graph']['nodes'][0]['parameters']['number_points'] = 4
        with self.assertRaises(ValueError):
            self.show.replace(ShowProject.model_validate(candidate), self.show.revision)
        self.assertEqual(self.show.project.model_dump(), project)

    def test_undo_and_seek_invalidate_prepared_graphs_and_clear_stale_output(self):
        project = self.show.project.model_dump()
        project['clips'][0]['endMs'] = 500
        self.show.replace(ShowProject.model_validate(project), self.show.revision)
        self.show.undo(self.show.revision)
        self.assertEqual(self.show.project.clips[0].endMs, 1000)
        self.show.control(ShowControl(action='play'))
        self.show.tick()
        self.assertIn('other', self.show.prefetched)
        self.show.control(ShowControl(action='seek', positionMs=1750))
        frames = self.show.frame({'default', 'other'})['rooms']
        self.assertTrue(all(room['activeClipId'] is None for room in frames))
        self.assertTrue(all(not room['values'][0]['brushes'].any() for room in frames))
