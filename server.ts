import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

function getServerSupabaseConfig(): { url: string; serviceRoleKey: string; anonKey: string } {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const anonKey = (process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '').trim();
  return { url, serviceRoleKey, anonKey };
}

function getServiceClient(): SupabaseClient | null {
  const { url, serviceRoleKey } = getServerSupabaseConfig();
  if (!url || !serviceRoleKey || !url.startsWith('https://') || url.includes('your-project-ref')) {
    return null;
  }
  return createClient(url, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

function getDetectedAppUrl(req: Request): string {
  const candidates = [
    process.env.VITE_PUBLIC_APP_URL,
    process.env.SHARED_APP_URL,
    process.env.APP_URL,
  ];
  for (const raw of candidates) {
    const trimmed = (raw || '').trim();
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      const host = parsed.hostname.toLowerCase();
      const isLocal =
        host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0' || host === '::1' || host === '[::1]';
      if ((parsed.protocol === 'https:' || parsed.protocol === 'http:') && !isLocal) {
        return parsed.origin.replace(/\/+$/, '');
      }
    } catch {
      // ignore invalid URL
    }
  }
  const forwardedProto = (req.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0]?.trim();
  const forwardedHost = (req.headers['x-forwarded-host'] as string | undefined)?.split(',')[0]?.trim();
  const proto = forwardedProto || req.protocol || 'http';
  const host = forwardedHost || req.get('host') || `localhost:${PORT}`;
  return `${proto}://${host}`.replace(/\/+$/, '');
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}

interface VerifiedAdminCaller {
  id: string;
  email: string;
  role_code: 'super_admin' | 'admin';
  full_name: string;
}

/**
 * Verifies the caller's Supabase JWT on the server and checks active Admin / Super Admin role in user_profiles.
 */
async function requireActiveAdminCaller(
  req: Request,
  adminClient: SupabaseClient
): Promise<{ caller: VerifiedAdminCaller } | { status: number; error: string }> {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    return { status: 401, error: 'Authentication required. Please sign in again.' };
  }

  const { data: userData, error: userErr } = await adminClient.auth.getUser(token);
  if (userErr || !userData.user) {
    return { status: 401, error: 'Your session has expired or is invalid. Please sign in again.' };
  }

  const { data: profile, error: profErr } = await adminClient
    .from('user_profiles')
    .select('id, email, full_name, role_code, approval_status, is_active')
    .eq('id', userData.user.id)
    .maybeSingle();

  if (profErr || !profile) {
    return { status: 403, error: 'Staff profile not found.' };
  }

  if (
    !profile.is_active ||
    profile.approval_status !== 'approved' ||
    (profile.role_code !== 'super_admin' && profile.role_code !== 'admin')
  ) {
    return { status: 403, error: 'Administrator privileges are required for this action.' };
  }

  return {
    caller: {
      id: profile.id,
      email: profile.email,
      full_name: profile.full_name,
      role_code: profile.role_code,
    },
  };
}

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  // Basic security headers (iframe-safe)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Direct download endpoint for the consolidated public Migration 007 SQL script
  app.get('/downloads/007_official_2027_candidates.sql', (_req: Request, res: Response) => {
    const filePath = path.resolve(
      __dirname,
      'supabase',
      'migrations',
      '007_official_2027_candidates.sql'
    );
    res.setHeader('Content-Type', 'application/sql; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="007_official_2027_candidates.sql"');
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(filePath, (err) => {
      if (err && !res.headersSent) {
        res.status(404).send('Migration file not found.');
      }
    });
  });

  // ---------------------------------------------------------------------------
  // 1. Health & Initial Super Admin Bootstrap Status
  //    Never returns emails, tokens, or sensitive details.
  // ---------------------------------------------------------------------------
  app.get('/api/admin/bootstrap-status', async (req: Request, res: Response) => {
    const appUrl = getDetectedAppUrl(req);
    const adminClient = getServiceClient();
    if (!adminClient) {
      res.json({
        serviceRoleReady: false,
        needsInitialAdmin: false,
        appUrl,
      });
      return;
    }

    try {
      const { count, error } = await adminClient
        .from('user_profiles')
        .select('id', { count: 'exact', head: true })
        .eq('role_code', 'super_admin')
        .eq('approval_status', 'approved')
        .eq('is_active', true);

      if (error) {
        res.status(200).json({
          serviceRoleReady: true,
          needsInitialAdmin: false,
          appUrl,
          schemaError: 'Unable to check administrator setup status.',
        });
        return;
      }

      res.json({
        serviceRoleReady: true,
        needsInitialAdmin: (count ?? 0) === 0,
        appUrl,
      });
    } catch {
      res.status(500).json({ error: 'Unable to check initial administrator setup status.' });
    }
  });

  // ---------------------------------------------------------------------------
  // 2. One-Time Initial Super Administrator Setup
  //    Locks itself permanently once any approved active super_admin exists.
  // ---------------------------------------------------------------------------
  app.post('/api/admin/bootstrap-super-admin', async (req: Request, res: Response) => {
    const adminClient = getServiceClient();
    if (!adminClient) {
      res.status(503).json({
        error:
          'Server staff management is not configured yet. Add SUPABASE_SERVICE_ROLE_KEY to your server environment variables.',
      });
      return;
    }

    const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (fullName.length < 2 || fullName.length > 120) {
      res.status(400).json({ error: 'Please enter the administrator full name (2–120 characters).' });
      return;
    }
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (password.length < 10 || password.length > 128) {
      res.status(400).json({ error: 'Password must be at least 10 characters long.' });
      return;
    }

    try {
      // Atomic check: block if ANY active approved Super Administrator already exists
      const { count, error: countErr } = await adminClient
        .from('user_profiles')
        .select('id', { count: 'exact', head: true })
        .eq('role_code', 'super_admin')
        .eq('approval_status', 'approved')
        .eq('is_active', true);

      if (countErr) {
        res.status(500).json({ error: 'Database tables are not ready yet. Run the SQL migrations first.' });
        return;
      }

      if ((count ?? 0) > 0) {
        res.status(409).json({
          error: 'An initial Super Administrator has already been configured. Please sign in normally.',
        });
        return;
      }

      // Create auth user (email pre-confirmed so admin can sign in immediately)
      const { data: created, error: createErr } = await adminClient.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: {
          full_name: fullName,
        },
      });

      if (createErr || !created.user) {
        res.status(400).json({ error: createErr?.message || 'Unable to create administrator account.' });
        return;
      }

      // Upsert user_profiles row as approved active Super Administrator
      const nowIso = new Date().toISOString();
      const { error: upsertErr } = await adminClient.from('user_profiles').upsert(
        {
          id: created.user.id,
          email,
          full_name: fullName,
          role_code: 'super_admin',
          approval_status: 'approved',
          is_active: true,
          approved_at: nowIso,
          updated_at: nowIso,
        },
        { onConflict: 'id' }
      );

      if (upsertErr) {
        res.status(500).json({ error: 'Account created, but failed to assign Super Administrator role.' });
        return;
      }

      await adminClient.from('audit_logs').insert({
        environment: 'production',
        actor_user_id: created.user.id,
        action: 'initial_super_admin_created',
        entity_type: 'user_profiles',
        entity_id: created.user.id,
        summary: `Initial Super Administrator account configured (${email}).`,
        metadata: { role_code: 'super_admin' },
      });

      res.status(201).json({
        created: true,
        userId: created.user.id,
        email,
        roleCode: 'super_admin',
      });
    } catch {
      res.status(500).json({ error: 'Unexpected error while setting up the initial administrator.' });
    }
  });

  // ---------------------------------------------------------------------------
  // 3. Create Staff Account (Server-Verified Admin / Super Admin Only)
  // ---------------------------------------------------------------------------
  app.post('/api/admin/staff/create', async (req: Request, res: Response) => {
    const adminClient = getServiceClient();
    if (!adminClient) {
      res.status(503).json({
        error:
          'Direct staff account creation requires SUPABASE_SERVICE_ROLE_KEY to be set in your server environment variables.',
      });
      return;
    }

    const authResult = await requireActiveAdminCaller(req, adminClient);
    if ('error' in authResult) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }
    const { caller } = authResult;

    const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const roleCode = req.body?.roleCode as string;
    const areaCouncilId = typeof req.body?.areaCouncilId === 'string' ? req.body.areaCouncilId.trim() : '';
    const assignmentType = req.body?.assignmentType === 'backup' ? 'backup' : 'primary';
    const environment = req.body?.environment === 'demo' ? 'demo' : 'production';

    if (fullName.length < 2 || fullName.length > 120) {
      res.status(400).json({ error: 'Please enter the staff member full name (2–120 characters).' });
      return;
    }
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (password.length < 8 || password.length > 128) {
      res.status(400).json({ error: 'Temporary password must be at least 8 characters long.' });
      return;
    }
    if (!['data_entry_officer', 'admin', 'super_admin'].includes(roleCode)) {
      res.status(400).json({ error: 'Invalid staff role selected.' });
      return;
    }

    // Anti-privilege-escalation: only Super Admin can create another Super Admin
    if (roleCode === 'super_admin' && caller.role_code !== 'super_admin') {
      res.status(403).json({ error: 'Only a Super Administrator can create a Super Administrator account.' });
      return;
    }

    try {
      const { data: created, error: createErr } = await adminClient.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: {
          full_name: fullName,
        },
      });

      if (createErr || !created.user) {
        res.status(400).json({ error: createErr?.message || 'Unable to create staff account.' });
        return;
      }

      const nowIso = new Date().toISOString();
      const { error: profErr } = await adminClient.from('user_profiles').upsert(
        {
          id: created.user.id,
          email,
          full_name: fullName,
          role_code: roleCode,
          approval_status: 'approved',
          is_active: true,
          approved_by: caller.id,
          approved_at: nowIso,
          updated_at: nowIso,
        },
        { onConflict: 'id' }
      );

      if (profErr) {
        res.status(500).json({ error: 'User created, but failed to configure staff profile.' });
        return;
      }

      // Optionally assign Data Entry Officer to an Area Council right away
      if (roleCode === 'data_entry_officer' && areaCouncilId) {
        await adminClient.from('officer_assignments').upsert(
          {
            environment,
            user_id: created.user.id,
            area_council_id: areaCouncilId,
            assignment_type: assignmentType,
            is_active: true,
            assigned_by: caller.id,
            updated_at: nowIso,
          },
          { onConflict: 'environment,user_id,area_council_id' }
        );
      }

      await adminClient.from('audit_logs').insert({
        environment: 'production',
        actor_user_id: caller.id,
        action: 'staff_account_created',
        entity_type: 'user_profiles',
        entity_id: created.user.id,
        summary: `${caller.full_name} created staff account ${email} (${roleCode}).`,
        metadata: {
          created_email: email,
          role_code: roleCode,
          area_council_id: areaCouncilId || null,
        },
      });

      res.status(201).json({
        created: true,
        userId: created.user.id,
        email,
        fullName,
        roleCode,
      });
    } catch {
      res.status(500).json({ error: 'Unexpected error while creating staff account.' });
    }
  });

  // ---------------------------------------------------------------------------
  // 4. Reset Staff Password (Server-Verified Admin / Super Admin Only)
  // ---------------------------------------------------------------------------
  app.post('/api/admin/staff/reset-password', async (req: Request, res: Response) => {
    const adminClient = getServiceClient();
    if (!adminClient) {
      res.status(503).json({
        error:
          'Password reset requires SUPABASE_SERVICE_ROLE_KEY to be configured on the server.',
      });
      return;
    }

    const authResult = await requireActiveAdminCaller(req, adminClient);
    if ('error' in authResult) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }
    const { caller } = authResult;

    const targetUserId = typeof req.body?.targetUserId === 'string' ? req.body.targetUserId.trim() : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (!targetUserId) {
      res.status(400).json({ error: 'Target staff account is required.' });
      return;
    }
    if (newPassword.length < 8 || newPassword.length > 128) {
      res.status(400).json({ error: 'New password must be at least 8 characters long.' });
      return;
    }

    try {
      const { data: targetProfile } = await adminClient
        .from('user_profiles')
        .select('id, email, role_code')
        .eq('id', targetUserId)
        .maybeSingle();

      if (!targetProfile) {
        res.status(404).json({ error: 'Staff account not found.' });
        return;
      }

      if (targetProfile.role_code === 'super_admin' && caller.role_code !== 'super_admin') {
        res.status(403).json({ error: 'Only a Super Administrator can reset a Super Administrator password.' });
        return;
      }

      const { error: updErr } = await adminClient.auth.admin.updateUserById(targetUserId, {
        password: newPassword,
      });

      if (updErr) {
        res.status(400).json({ error: updErr.message || 'Unable to reset password.' });
        return;
      }

      await adminClient.from('audit_logs').insert({
        environment: 'production',
        actor_user_id: caller.id,
        action: 'staff_password_reset',
        entity_type: 'user_profiles',
        entity_id: targetUserId,
        summary: `${caller.full_name} reset password for ${targetProfile.email}.`,
      });

      res.json({ updated: true });
    } catch {
      res.status(500).json({ error: 'Unexpected error while resetting password.' });
    }
  });

  return app;
}

async function startServer() {
  const app = createApp();
  const httpServer = http.createServer(app);

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
        hmr: process.env.DISABLE_HMR !== 'true' ? { server: httpServer } : false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`FCT-ECC server running on http://0.0.0.0:${PORT}`);
  });
}

// Only auto-start when run directly (allows importing createApp() in automated tests)
const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isDirectRun) {
  void startServer();
}
