"""Authenticated GDTF Share access outside the playback path."""
import asyncio
from functools import cached_property
from itertools import islice
import logging
from os import environ
from pathlib import Path
from tempfile import NamedTemporaryFile
from time import time

import httpx
from dotenv import dotenv_values
from pydantic import BaseModel, TypeAdapter

from .gdtf import MAX_ARCHIVE_BYTES

logger = logging.getLogger(__name__)
REFRESH_SECONDS = 7200


class CatalogMode(BaseModel):
    name: str
    dmxfootprint: int


class CatalogEntry(BaseModel):
    rid: int
    manufacturer: str
    fixture: str
    name: str = ''
    long_name: str = ''
    revision: str
    uploader: str
    modes: list[CatalogMode]

    @cached_property
    def search_text(self):
        return ' '.join((self.manufacturer, self.fixture, self.name, self.long_name)).casefold()


CATALOG = TypeAdapter(list[CatalogEntry])


class GdtfCatalog:
    def __init__(self, path: Path):
        self.path = path
        self.lock = asyncio.Lock()
        self.entries = None
        self.next_refresh = 0
        self.refresh_task = None
        try:
            with path.open('rb') as cache:
                self.entries = CATALOG.validate_json(cache.read())
            self.next_refresh = path.stat().st_mtime + REFRESH_SECONDS
        except FileNotFoundError:
            pass
        except (OSError, ValueError):
            logger.warning('Could not read the local GDTF fixture catalog.')
        self.http = httpx.AsyncClient(base_url='https://gdtf-share.com/apis/public/', timeout=20)

    async def close(self):
        if self.refresh_task is not None:
            self.refresh_task.cancel()
            await asyncio.gather(self.refresh_task, return_exceptions=True)
        await self.http.aclose()

    async def login(self):
        settings = {**dotenv_values(Path(__file__).resolve().parents[2] / '.env.local'), **environ}
        user, password = settings.get('GDTF_SHARE_USER'), settings.get('GDTF_SHARE_PASSWORD')
        if not user or not password:
            raise ValueError('Set GDTF_SHARE_USER and GDTF_SHARE_PASSWORD or import a local GDTF file.')
        response = await self.http.post('login.php', json={'user': user, 'password': password})
        response.raise_for_status()
        if response.json().get('result') is not True:
            raise ValueError('GDTF Share rejected the configured account.')

    def save(self, entries):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with NamedTemporaryFile(dir=self.path.parent, delete=False) as cache:
            temporary = Path(cache.name)
            try:
                cache.write(CATALOG.dump_json(entries))
                cache.close()
                temporary.replace(self.path)
            finally:
                temporary.unlink(missing_ok=True)

    async def refresh(self):
        try:
            async with self.lock:
                response = await self.http.get('getList.php')
                if response.status_code == 401:
                    await self.login()
                    response = await self.http.get('getList.php')
                response.raise_for_status()
            entries = CATALOG.validate_python([
                {**entry, 'name': entry.get('Name') or entry.get('name') or '',
                 'long_name': entry.get('LongName') or entry.get('longName') or ''}
                for entry in response.json()['list']
            ])
        except (httpx.HTTPError, KeyError, ValueError):
            if self.entries is None:
                raise
            self.next_refresh = time() + 300
            logger.warning('GDTF Share catalog refresh failed. Using the local snapshot.')
            return self.entries
        self.entries = sorted(entries, key=lambda entry: (entry.manufacturer.casefold(),
                                                          entry.fixture.casefold(), -entry.rid))
        self.next_refresh = time() + REFRESH_SECONDS
        try:
            await asyncio.to_thread(self.save, self.entries)
        except OSError:
            logger.warning('Could not save the local GDTF fixture catalog.')
        return self.entries

    async def snapshot(self):
        if time() >= self.next_refresh and (self.refresh_task is None or self.refresh_task.done()):
            self.refresh_task = asyncio.create_task(self.refresh())
        if self.entries is None:
            return await asyncio.shield(self.refresh_task)
        return self.entries

    async def search(self, query, *, offset=0, limit=50):
        terms = query.casefold().split()
        entries = await self.snapshot()
        if not terms:
            return entries[offset:offset + limit]
        matches = (entry for entry in entries if all(term in entry.search_text for term in terms))
        return list(islice(matches, offset, offset + limit))

    async def download(self, revision):
        async with self.lock:
            for attempt in range(2):
                async with self.http.stream('GET', 'downloadFile.php', params={'rid': revision}) as response:
                    if response.status_code != 401 or attempt:
                        response.raise_for_status()
                        data = bytearray()
                        async for part in response.aiter_bytes():
                            data.extend(part)
                            if len(data) > MAX_ARCHIVE_BYTES:
                                raise ValueError('GDTF archive exceeds 16 MB')
                        return bytes(data)
                await self.login()
