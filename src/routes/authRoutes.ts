import { Request, Response, Router } from 'express';
import { db } from '../db/database';
import { ensureSqliteOrganizerProfile, resolveRequestUser, syncFirebaseUserToDb } from '../middleware/appAuth';
import { verifyFirebaseBearer } from '../middleware/firebaseAuth';
import { AuthService } from '../services/auth';
import { EmailService } from '../services/email';
import {
  isValidEmail,
  MAX_NAME_LENGTH,
  MAX_PASSWORD_LENGTH,
  NIGERIAN_PHONE_DIGITS,
  normalizeEmail,
  normalizeName,
  normalizeNigerianPhoneInput,
  toNigerianE164,
} from '../utils/authValidation';

const router = Router();

// POST /api/auth/register
router.post('/register', async (req: Request, res: Response) => {
  const { password, role } = req.body;
  const email = typeof req.body.email === 'string' ? normalizeEmail(req.body.email) : '';
  const name = typeof req.body.name === 'string' ? normalizeName(req.body.name) : '';
  const rawPhone = typeof req.body.phone === 'string' ? req.body.phone : '';
  const phoneResult = normalizeNigerianPhoneInput(rawPhone);

  if (!email || typeof password !== 'string' || !name || !rawPhone.trim()) {
    return res.status(400).json({ error: 'Name, email, password, and phone number are required.' });
  }

  if (name.length > MAX_NAME_LENGTH) {
    return res.status(400).json({ error: `Name must be ${MAX_NAME_LENGTH} characters or fewer.` });
  }

  if (!isValidEmail(email)) {
    return res.status(400).json({ error: 'Enter a valid email address.' });
  }

  if (phoneResult.error || phoneResult.digits.length !== NIGERIAN_PHONE_DIGITS) {
    return res.status(400).json({ error: phoneResult.error || 'Enter a valid 10-digit Nigerian phone number after +234.' });
  }

  if (password.length > MAX_PASSWORD_LENGTH) {
    return res.status(400).json({ error: `Password must be ${MAX_PASSWORD_LENGTH} characters or fewer.` });
  }

  if (password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
  }

  const existingUser = db.getUserByEmail(email);
  if (existingUser) {
    return res.status(409).json({ error: 'A user with this email address already exists.' });
  }

  const phone = toNigerianE164(phoneResult.digits);
  if (db.getUserByPhone(phone)) {
    return res.status(409).json({ error: 'A user with this phone number already exists.' });
  }

  const userRole = role === 'ORGANIZER' ? 'ORGANIZER' : 'CUSTOMER';
  const passwordHash = AuthService.hashPassword(password);

  const user = db.createUser(
    {
      email,
      name,
      phone,
      role: userRole,
    },
    passwordHash,
  );

  const token = AuthService.generateToken(user);

  db.addAuditLog({
    actor_id: user.id,
    actor_role: user.role,
    action: 'USER_REGISTERED',
    entity_type: 'USER',
    entity_id: user.id,
    details_json: JSON.stringify({ email: user.email, role: user.role }),
  });

  // Account creation has already succeeded. A mail-provider failure must not
  // turn that success into a confusing client error (or invite a retry that
  // creates a duplicate-account response).
  try {
    await EmailService.sendWelcomeEmail(user.email, { name: user.name, role: user.role });
  } catch (error) {
    console.error('Welcome email delivery failed after registration', { userId: user.id, error });
  }

  res.status(201).json({ token, user });
});

// POST /api/auth/login
router.post('/login', (req: Request, res: Response) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required.' });
  }

  const user = db.getUserByEmail(email);
  if (!user) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }

  const passwordHash = db.userPasswords.get(user.id);
  if (!passwordHash || !AuthService.comparePassword(password, passwordHash)) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }

  if (user.is_suspended) {
    return res.status(403).json({ error: 'Your account has been suspended. Please contact platform admin.' });
  }

  const token = AuthService.generateToken(user);

  db.addAuditLog({
    actor_id: user.id,
    actor_role: user.role,
    action: 'USER_LOGIN',
    entity_type: 'USER',
    entity_id: user.id,
    details_json: JSON.stringify({ email: user.email }),
  });

  res.json({ token, user });
});

// POST /api/auth/forgot-password
router.post('/forgot-password', async (req: Request, res: Response) => {
  const { email } = req.body;
  if (!email) {
    return res.status(400).json({ error: 'Email is required.' });
  }

  const user = db.getUserByEmail(email);
  if (user) {
    const resetToken = db.createPasswordResetToken(user.id);
    const appUrl = process.env.APP_URL || 'http://localhost:3000';
    const resetUrl = `${appUrl}/reset-password?token=${resetToken}`;

    await EmailService.sendPasswordResetEmail(user.email, {
      name: user.name,
      resetUrl,
      token: resetToken,
    });

    db.addAuditLog({
      actor_id: user.id,
      actor_role: user.role,
      action: 'PASSWORD_RESET_REQUESTED',
      entity_type: 'USER',
      entity_id: user.id,
      details_json: JSON.stringify({ email: user.email }),
    });
  }

  // Always return success to prevent email enumeration attacks
  res.json({
    message: 'If an account exists with that email address, password reset instructions have been sent.',
  });
});

// POST /api/auth/reset-password
router.post('/reset-password', (req: Request, res: Response) => {
  const { token, password } = req.body;

  if (!token || !password) {
    return res.status(400).json({ error: 'Reset token and new password are required.' });
  }

  if (password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
  }

  const userId = db.verifyPasswordResetToken(token);
  if (!userId) {
    return res.status(400).json({ error: 'Invalid or expired password reset token.' });
  }

  const newHash = AuthService.hashPassword(password);
  const success = db.resetUserPassword(token, newHash);

  if (!success) {
    return res.status(400).json({ error: 'Failed to reset password.' });
  }

  const user = db.getUserById(userId);
  if (user) {
    db.addAuditLog({
      actor_id: user.id,
      actor_role: user.role,
      action: 'PASSWORD_RESET_SUCCESSFUL',
      entity_type: 'USER',
      entity_id: user.id,
      details_json: JSON.stringify({ email: user.email }),
    });
  }

  res.json({ message: 'Password has been successfully reset. You may now log in.' });
});

// POST /api/auth/firebase-sync (Verifies Firebase Google ID token & syncs user into SQLite)
router.post('/firebase-sync', async (req: Request, res: Response) => {
  const firebaseUser = await verifyFirebaseBearer(req);
  if (!firebaseUser) {
    return res.status(401).json({ error: 'Valid Google sign-in token required.' });
  }

  const preferredRole = req.body?.preferred_role === 'ORGANIZER' ? 'ORGANIZER' : 'CUSTOMER';
  const user = syncFirebaseUserToDb(firebaseUser, preferredRole);

  if (user.is_suspended) {
    return res.status(403).json({ error: 'Your account has been suspended. Please contact platform admin.' });
  }

  const organizerProfile =
    user.role === 'ORGANIZER' || user.role === 'ADMIN'
      ? Array.from(db.organizers.values()).find((o) => o.user_id === user.id)
      : undefined;

  res.json({ user, organizerProfile });
});

// PATCH /api/auth/role (Allows a signed-in non-admin user to switch between CUSTOMER and ORGANIZER)
router.patch('/role', async (req: Request, res: Response) => {
  const user = await resolveRequestUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const nextRole = req.body?.role;
  if (nextRole !== 'CUSTOMER' && nextRole !== 'ORGANIZER') {
    return res.status(400).json({ error: 'Role must be CUSTOMER or ORGANIZER.' });
  }

  if (user.role === 'ADMIN') {
    return res.json({ user, organizerProfile: ensureSqliteOrganizerProfile(user) });
  }

  user.role = nextRole;
  user.updated_at = new Date().toISOString();
  db.users.set(user.id, user);

  const organizerProfile = nextRole === 'ORGANIZER' ? ensureSqliteOrganizerProfile(user) : undefined;

  db.addAuditLog({
    actor_id: user.id,
    actor_role: user.role,
    action: 'USER_ROLE_UPDATED',
    entity_type: 'USER',
    entity_id: user.id,
    details_json: JSON.stringify({ role: nextRole }),
  });

  res.json({ user, organizerProfile });
});

// GET /api/auth/me (Accepts Firebase Google ID token or legacy session JWT)
router.get('/me', async (req: Request, res: Response) => {
  const user = await resolveRequestUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Invalid or expired token.' });
  }

  let organizerProfile = undefined;
  if (user.role === 'ORGANIZER' || user.role === 'ADMIN') {
    for (const org of db.organizers.values()) {
      if (org.user_id === user.id) {
        organizerProfile = org;
        break;
      }
    }
  }

  res.json({ user, organizerProfile });
});

export default router;
