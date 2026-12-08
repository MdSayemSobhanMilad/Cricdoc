/*
 * app/api/[...path]/route.js — Next.js App Router entry for the
 * whole API. It adapts the Next Request to the (req, res) shape the
 * existing dispatcher (lib/dispatch.js) and HTTP adapter
 * (lib/http.js) expect, so every handler, permission check and
 * version-checked score write behaves exactly as before.
 *
 * Routing mirrors the old server.js / Vercel grouped files:
 *   /api/<action>                              singleAction
 *   /api/auth/<action>                         authAction
 *   /api/tournaments/:id                       tournament
 *   /api/tournaments/:id/assignments           tournamentAssignments
 *   /api/tournaments/:id/assignments/:userId   tournamentAssignmentUser
 *   /api/matches/:id                           match
 *   /api/matches/:id/reset-score               matchResetScore
 *   /api/scores/:matchId                       score
 *   /api/users/:id (PUT/DELETE)                user
 *   /api/users (POST create)                   singleAction
 */
import { NextResponse } from 'next/server';
import dispatch from '../../../lib/dispatch.js';
import Db from '../../../lib/db.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* Demo mode: CRICKET_DB=memory keeps all data in RAM (lost on
 * restart). Production uses DATABASE_URL (PostgreSQL). */
if (process.env.CRICKET_DB === 'memory' && !globalThis.__cricdocMemoryDb) {
  globalThis.__cricdocMemoryDb = Db.createMemoryDb();
  Db.setDbForTests(globalThis.__cricdocMemoryDb);
  console.warn('[cricdoc] WARNING: CRICKET_DB=memory — demo mode. ' +
    'All data is kept in RAM and is LOST when the server restarts. ' +
    'Set DATABASE_URL (PostgreSQL) for real use.');
}

function apiRoute(segments) {
  if (segments.length === 1) return dispatch.singleAction;
  if (segments.length === 2 && segments[0] === 'auth') return dispatch.authAction;
  if (segments[0] === 'tournaments') {
    if (segments.length === 2) return dispatch.tournament;
    if (segments.length === 3 && segments[2] === 'assignments') return dispatch.tournamentAssignments;
    if (segments.length === 4 && segments[2] === 'assignments') return dispatch.tournamentAssignmentUser;
  }
  if (segments[0] === 'matches') {
    if (segments.length === 2) return dispatch.match;
    if (segments.length === 3 && segments[2] === 'reset-score') return dispatch.matchResetScore;
  }
  if (segments.length === 2 && segments[0] === 'scores') return dispatch.score;
  if (segments.length === 2 && segments[0] === 'users') return dispatch.user;
  return null;
}

async function handle(request, context) {
  const params = await context.params;
  const segments = (params.path || []).map(s => {
    try { return decodeURIComponent(s); } catch (e) { return s; }
  });
  const handler = apiRoute(segments);
  if (!handler) {
    return NextResponse.json({ ok: false, error: 'not-found' }, { status: 404 });
  }

  const url = new URL(request.url);
  let body = undefined;
  if (request.method !== 'GET' && request.method !== 'DELETE') {
    try { body = await request.json(); } catch (e) { body = {}; }
  }
  const headers = {};
  request.headers.forEach((value, key) => { headers[key.toLowerCase()] = value; });

  const req = {
    method: request.method,
    url: url.pathname + url.search,
    headers,
    body,
    query: undefined
  };
  const captured = { statusCode: 200, headers: {}, body: '' };
  const res = {
    set statusCode(code) { captured.statusCode = code; },
    get statusCode() { return captured.statusCode; },
    setHeader(name, value) { captured.headers[name] = value; },
    end(chunk) { captured.body = chunk ? String(chunk) : ''; }
  };

  await handler(req, res);

  let json = null;
  try { json = JSON.parse(captured.body); } catch (e) { /* fall through */ }
  if (json !== null) {
    return NextResponse.json(json, { status: captured.statusCode, headers: captured.headers });
  }
  return new NextResponse(captured.body, { status: captured.statusCode, headers: captured.headers });
}

export async function GET(request, context) { return handle(request, context); }
export async function POST(request, context) { return handle(request, context); }
export async function PUT(request, context) { return handle(request, context); }
export async function DELETE(request, context) { return handle(request, context); }
