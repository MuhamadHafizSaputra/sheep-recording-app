import { NextResponse, type NextRequest } from 'next/server';

const LOCAL_EXPO_ORIGINS = [
  'http://localhost:8081',
  'http://127.0.0.1:8081',
  'http://localhost:19006',
  'http://127.0.0.1:19006',
  'http://localhost:3000',
] as const;

const ALLOWED_METHODS = 'GET,POST,PATCH,DELETE,OPTIONS';
const ALLOWED_HEADERS = 'Authorization,Content-Type,X-Farm-Id,X-Device-Code';
const MAX_AGE_SECONDS = '86400';

function normalizeOrigin(origin: string): string {
  return origin.trim().replace(/\/+$/, '');
}

function getAllowedOrigins(): Set<string> {
  const allowed = new Set<string>();

  const configured = process.env.CORS_ALLOWED_ORIGINS;
  if (configured) {
    for (const part of configured.split(',')) {
      const normalized = normalizeOrigin(part);
      if (normalized) {
        allowed.add(normalized);
      }
    }
  }

  const authMode = (process.env.AUTH_MODE ?? 'local_jwt').trim().toLowerCase();
  const isLocalOrDev = authMode === 'local_jwt' || process.env.NODE_ENV !== 'production';
  if (isLocalOrDev) {
    for (const origin of LOCAL_EXPO_ORIGINS) {
      allowed.add(origin);
    }
  }

  return allowed;
}

function appendVaryOrigin(headers: Headers): void {
  const existing = headers.get('Vary');
  if (!existing) {
    headers.set('Vary', 'Origin');
    return;
  }
  const values = existing.split(',').map((v) => v.trim().toLowerCase());
  if (!values.includes('origin')) {
    headers.set('Vary', `${existing}, Origin`);
  }
}

export function middleware(request: NextRequest) {
  const rawOrigin = request.headers.get('origin');
  const origin = rawOrigin ? normalizeOrigin(rawOrigin) : null;
  const isAllowed = origin !== null && getAllowedOrigins().has(origin);

  if (request.method === 'OPTIONS') {
    const response = new NextResponse(null, { status: 204 });
    appendVaryOrigin(response.headers);
    if (isAllowed && origin) {
      response.headers.set('Access-Control-Allow-Origin', origin);
      response.headers.set('Access-Control-Allow-Methods', ALLOWED_METHODS);
      response.headers.set('Access-Control-Allow-Headers', ALLOWED_HEADERS);
      response.headers.set('Access-Control-Max-Age', MAX_AGE_SECONDS);
    }
    return response;
  }

  const response = NextResponse.next();
  if (isAllowed && origin) {
    response.headers.set('Access-Control-Allow-Origin', origin);
    appendVaryOrigin(response.headers);
  }
  return response;
}

export const config = {
  matcher: ['/api/v1/:path*'],
};
