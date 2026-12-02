import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { AddressInfo, Server } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import bcrypt from 'bcrypt';
import express from 'express';

// Setup isolated environment before importing server modules
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'quizz-auth-test-'));
process.env.DATA_DIR = tempDir;
process.env.JWT_SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef';
process.env.ADMIN_USERNAME = 'testadmin';
process.env.ADMIN_PASSWORD = 'adminpassword123';

let server: Server;
let baseUrl: string;
let dbInstance: typeof import('../src/db').db;

before(async () => {
  const dbModule = await import('../src/db');
  const { authRouter } = await import('../src/routes/auth');
  await dbModule.initDb();
  dbInstance = dbModule.db;

  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRouter);

  await new Promise<void>((resolve) => {
    server = app.listen(0, () => {
      const address = server.address() as AddressInfo;
      baseUrl = `http://localhost:${address.port}/api/auth`;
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
    // Ignore cleanup error on Windows if file lock lingers briefly
  }
});

describe('User Registration - Any valid email domain', () => {
  const domains = [
    { email: 'user.gmail@gmail.com', username: 'Gmail User' },
    { email: 'developer@company.co.uk', username: 'UK Dev' },
    { email: 'student@university.edu', username: 'Edu Student' },
    { email: 'admin@sub.domain.org', username: 'Org Admin' },
    { email: 'player@custom-quiz-host.io', username: 'IO Player' },
    { email: 'contact@nonprofit.ngo', username: 'NGO Contact' },
  ];

  for (const { email, username } of domains) {
    it(`should successfully register with domain ${email.split('@')[1]}`, async () => {
      const res = await fetch(`${baseUrl}/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: 'password123', username }),
      });

      assert.equal(res.status, 201, `Failed to register ${email}: ${res.status}`);
      const data = (await res.json()) as { token?: string };
      assert.ok(data.token, 'Expected JWT token in response');
      assert.equal(typeof data.token, 'string');

      // Verify row in database
      const row = await dbInstance.get<{ email: string; username: string; password_hash: string }>(
        'SELECT email, username, password_hash FROM users WHERE email = ?',
        email.toLowerCase(),
      );
      assert.ok(row, 'User row should exist in database');
      assert.equal(row.email, email.toLowerCase());
      assert.equal(row.username, username);

      // Verify password was hashed and not stored in plaintext
      assert.notEqual(row.password_hash, 'password123');
      const validHash = await bcrypt.compare('password123', row.password_hash);
      assert.equal(validHash, true, 'Password hash should match');
    });
  }
});

describe('User Registration - Invalid email formats', () => {
  const invalidEmails = [
    'plainaddress',
    'missingdomain@',
    '@missinguser.com',
    'missingdot@domain',
    'spaces in@domain.com',
    'two@@domain.com',
    '',
  ];

  for (const email of invalidEmails) {
    it(`should reject invalid email: "${email}"`, async () => {
      const res = await fetch(`${baseUrl}/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: 'password123', username: 'Test User' }),
      });

      assert.equal(res.status, 400);
      const data = (await res.json()) as { error?: string };
      assert.equal(data.error, 'Invalid email address');
    });
  }
});

describe('User Registration - Duplicate email prevention', () => {
  it('should reject registration if email is already taken', async () => {
    const email = 'unique.person@service.net';
    const firstRes = await fetch(`${baseUrl}/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'password123', username: 'First Person' }),
    });
    assert.equal(firstRes.status, 201);

    const duplicateRes = await fetch(`${baseUrl}/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'password123', username: 'Duplicate Person' }),
    });
    assert.equal(duplicateRes.status, 409);
    const data = (await duplicateRes.json()) as { error?: string };
    assert.equal(data.error, 'An account with this email already exists');
  });

  it('should reject duplicate email case-insensitively', async () => {
    const email = 'case.test@anydomain.org';
    const firstRes = await fetch(`${baseUrl}/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'password123', username: 'Lower Case' }),
    });
    assert.equal(firstRes.status, 201);

    const duplicateRes = await fetch(`${baseUrl}/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: email.toUpperCase(),
        password: 'password123',
        username: 'Upper Case',
      }),
    });
    assert.equal(duplicateRes.status, 409);
    const data = (await duplicateRes.json()) as { error?: string };
    assert.equal(data.error, 'An account with this email already exists');
  });
});

describe('User Registration - Password and username validation', () => {
  it('should reject password shorter than 6 characters', async () => {
    const res = await fetch(`${baseUrl}/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'shortpass@example.com',
        password: '12345',
        username: 'Short Pass',
      }),
    });
    assert.equal(res.status, 400);
    const data = (await res.json()) as { error?: string };
    assert.equal(data.error, 'Password must be at least 6 characters');
  });

  it('should reject missing or empty username', async () => {
    const res = await fetch(`${baseUrl}/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'nousername@example.com',
        password: 'password123',
        username: '   ',
      }),
    });
    assert.equal(res.status, 400);
    const data = (await res.json()) as { error?: string };
    assert.equal(data.error, 'Username is required');
  });
});

describe('Login and Authentication after registration', () => {
  const email = 'logintest@free-email-service.com';
  const password = 'CorrectPassword987!';
  const username = 'Login Verified';

  before(async () => {
    const regRes = await fetch(`${baseUrl}/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, username }),
    });
    assert.equal(regRes.status, 201);
  });

  it('should successfully log in with registered credentials', async () => {
    const res = await fetch(`${baseUrl}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });

    assert.equal(res.status, 200);
    const data = (await res.json()) as { token?: string };
    assert.ok(data.token, 'Expected JWT token on successful login');

    // Test /me endpoint using the received token
    const meRes = await fetch(`${baseUrl}/me`, {
      headers: { Authorization: `Bearer ${data.token}` },
    });
    assert.equal(meRes.status, 200);
    const meData = (await meRes.json()) as {
      ok: boolean;
      role: string;
      email: string;
      username: string;
    };
    assert.equal(meData.ok, true);
    assert.equal(meData.role, 'user');
    assert.equal(meData.email, email);
    assert.equal(meData.username, username);
  });

  it('should allow login with case-insensitive email', async () => {
    const res = await fetch(`${baseUrl}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email.toUpperCase(), password }),
    });

    assert.equal(res.status, 200);
    const data = (await res.json()) as { token?: string };
    assert.ok(data.token);
  });

  it('should reject login with wrong password', async () => {
    const res = await fetch(`${baseUrl}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'WrongPassword!' }),
    });

    assert.equal(res.status, 401);
    const data = (await res.json()) as { error?: string };
    assert.equal(data.error, 'Invalid credentials');
  });

  it('should reject login for non-existent user', async () => {
    const res = await fetch(`${baseUrl}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'nobody@nowhere.xyz', password: 'password123' }),
    });

    assert.equal(res.status, 401);
    const data = (await res.json()) as { error?: string };
    assert.equal(data.error, 'Invalid credentials');
  });
});
