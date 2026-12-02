import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { AddressInfo, Server } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import cookieParser from 'cookie-parser';
import express from 'express';

// Isolated environment — must be set before importing any server modules
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'quizz-sessions-test-'));
process.env.DATA_DIR = tempDir;
process.env.JWT_SECRET = 'test-sessions-jwt-secret-32chars!!';
process.env.ADMIN_USERNAME = 'testadmin';
process.env.ADMIN_PASSWORD = 'adminpassword123';

let server: Server;
let adminBaseUrl: string;
let adminToken: string;
let userToken: string;
let otherUserToken: string;
let userId1: number;
let userId2: number;
let dbInstance: typeof import('../src/db').db;

before(async () => {
  const dbModule = await import('../src/db');
  const { adminRouter } = await import('../src/routes/admin');
  const { authRouter } = await import('../src/routes/auth');
  const { signToken } = await import('../src/middleware');

  await dbModule.initDb();
  dbInstance = dbModule.db;

  // Create two regular users for ownership tests
  const hash = (await import('../src/passwords')).hashPassword;
  const pw = await hash('userpassword123');
  const r1 = await dbModule.db.run(
    "INSERT INTO users (email, username, password_hash) VALUES ('user1@test.com', 'User1', ?)",
    [pw],
  );
  const r2 = await dbModule.db.run(
    "INSERT INTO users (email, username, password_hash) VALUES ('user2@test.com', 'User2', ?)",
    [pw],
  );

  const adminRow = await dbModule.db.get<{ id: number }>('SELECT id FROM admins LIMIT 1');
  adminToken = signToken({ id: adminRow!.id, role: 'super_admin', username: 'testadmin' });
  userId1 = r1.lastID!;
  userId2 = r2.lastID!;
  userToken = signToken({ id: userId1, role: 'user', username: 'User1' });
  otherUserToken = signToken({ id: userId2, role: 'user', username: 'User2' });

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/admin', adminRouter);
  app.use('/api/auth', authRouter);

  await new Promise<void>((resolve) => {
    server = app.listen(0, () => {
      const address = server.address() as AddressInfo;
      adminBaseUrl = `http://localhost:${address.port}/api/admin`;
      resolve();
    });
  });
});

after(async () => {
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  if (dbInstance) {
    await dbInstance.close();
  }
  try {
    fs.rmSync(tempDir, { recursive: true, force: true });
  } catch {
    // ignore cleanup errors on Windows
  }
});

/** Helper: create a quiz and then a session owned by the given user (null = super_admin). */
async function createSession(token: string, userId?: number): Promise<{ sessionId: number; quizId: number }> {
  // Insert a quiz: if userId provided, make it owned by that user so they can create a session
  const ownerKind = userId != null ? 'user' : 'admin';
  const qr = await dbInstance.run(
    'INSERT INTO quizzes (title, description, owner_kind, owner_id) VALUES (?, ?, ?, ?)',
    ['Test Quiz', '', ownerKind, userId ?? null],
  );
  const quizId = qr.lastID!;
  await dbInstance.run(
    'INSERT INTO questions (quiz_id, text, options, correct_index) VALUES (?, ?, ?, ?)',
    [quizId, 'Q?', JSON.stringify(['A', 'B']), 0],
  );

  const res = await fetch(`${adminBaseUrl}/sessions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ quizId }),
  });
  assert.equal(res.status, 201, `createSession failed: ${res.status}`);
  const data = (await res.json()) as { id: number };
  return { sessionId: data.id, quizId };
}

describe('DELETE /api/admin/sessions/:id', () => {
  it('returns 401 without a token', async () => {
    const { sessionId } = await createSession(adminToken);
    const res = await fetch(`${adminBaseUrl}/sessions/${sessionId}`, { method: 'DELETE' });
    assert.equal(res.status, 401);
  });

  it('super admin can delete any session', async () => {
    const { sessionId } = await createSession(adminToken);
    const res = await fetch(`${adminBaseUrl}/sessions/${sessionId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { ok: boolean };
    assert.equal(body.ok, true);
  });

  it('session no longer exists after deletion', async () => {
    const { sessionId } = await createSession(adminToken);
    await fetch(`${adminBaseUrl}/sessions/${sessionId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const check = await fetch(`${adminBaseUrl}/sessions/${sessionId}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(check.status, 404, 'Session should be gone after deletion');
  });

  it('deletes associated players and answers (cascade)', async () => {
    const { sessionId } = await createSession(adminToken);

    // Insert a player + answer into the session
    const pr = await dbInstance.run(
      "INSERT INTO players (session_id, username) VALUES (?, 'TestPlayer')",
      [sessionId],
    );
    const playerId = pr.lastID!;
    await dbInstance.run(
      'INSERT INTO answers (player_id, session_id, question_id, chosen_index) VALUES (?, ?, 1, 0)',
      [playerId, sessionId],
    );

    // Confirm they exist
    const before = await dbInstance.get('SELECT id FROM players WHERE id = ?', [playerId]);
    assert.ok(before, 'Player should exist before deletion');

    await fetch(`${adminBaseUrl}/sessions/${sessionId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });

    const afterPlayer = await dbInstance.get('SELECT id FROM players WHERE id = ?', [playerId]);
    assert.equal(afterPlayer, undefined, 'Player should be deleted via CASCADE');

    const afterAnswer = await dbInstance.get(
      'SELECT id FROM answers WHERE player_id = ?',
      [playerId],
    );
    assert.equal(afterAnswer, undefined, 'Answers should be deleted via CASCADE');
  });

  it('user can delete their own session', async () => {
    const { sessionId } = await createSession(userToken, userId1);
    const res = await fetch(`${adminBaseUrl}/sessions/${sessionId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${userToken}` },
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { ok: boolean };
    assert.equal(body.ok, true);
  });

  it("user cannot delete another user's session (returns 404)", async () => {
    const { sessionId } = await createSession(userToken, userId1);
    const res = await fetch(`${adminBaseUrl}/sessions/${sessionId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${otherUserToken}` },
    });
    assert.equal(res.status, 404, "Should not be able to delete another user's session");
  });

  it('returns 404 for non-existent session', async () => {
    const res = await fetch(`${adminBaseUrl}/sessions/999999`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(res.status, 404);
  });

  it('deletion persists after re-fetching session list', async () => {
    const { sessionId } = await createSession(adminToken);

    // Confirm it appears in list
    const listBefore = await fetch(`${adminBaseUrl}/sessions`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const beforeData = (await listBefore.json()) as Array<{ id: number }>;
    assert.ok(
      beforeData.some((s) => s.id === sessionId),
      'Session should appear in list before deletion',
    );

    // Delete
    await fetch(`${adminBaseUrl}/sessions/${sessionId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });

    // Confirm it no longer appears in list (simulates page refresh)
    const listAfter = await fetch(`${adminBaseUrl}/sessions`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const afterData = (await listAfter.json()) as Array<{ id: number }>;
    assert.ok(
      !afterData.some((s) => s.id === sessionId),
      'Session should not appear in list after deletion (persists after refresh)',
    );
  });
});
