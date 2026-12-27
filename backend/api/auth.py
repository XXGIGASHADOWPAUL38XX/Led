"""Verify hosted Supabase sessions before the HTTP or WebSocket workspace opens."""
import base64
from dataclasses import dataclass, field
import json
from pathlib import Path
import os
import ssl
import time
from uuid import UUID

from dotenv import dotenv_values
import httpx
import truststore


TLS = truststore.SSLContext(ssl.PROTOCOL_TLS_CLIENT)


@dataclass(frozen=True)
class Identity:
    user_id: UUID
    token: str = field(repr=False)
    expires: int


class SupabaseAuth:
    def __init__(self):
        settings = {**dotenv_values(Path(__file__).resolve().parents[2] / '.env.local'), **os.environ}
        self.url = (settings.get('LED_SUPABASE_URL') or '').rstrip('/')
        self.key = settings.get('LED_SUPABASE_PUBLISHABLE_KEY') or ''
        self.client = httpx.AsyncClient(verify=TLS, timeout=8)

    async def verify(self, token):
        if not self.url or not self.key or not token or len(token) > 8192:
            return None
        try:
            _, payload, _ = token.split('.')
            claims = json.loads(base64.urlsafe_b64decode(payload + '=' * (-len(payload) % 4)))
            expires = int(claims['exp'])
            user_id = UUID(claims['sub'])
            if expires <= time.time() or claims['iss'] != f'{self.url}/auth/v1' or claims['role'] != 'authenticated':
                return None
            response = await self.client.get(f'{self.url}/auth/v1/user',
                                             headers={'apikey': self.key, 'Authorization': f'Bearer {token}'})
            if response.status_code != 200 or UUID(response.json()['id']) != user_id:
                return None
        except (ValueError, KeyError, TypeError, httpx.RequestError):
            return None
        return Identity(user_id, token, expires)
