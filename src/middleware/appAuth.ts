import { NextFunction, Request, Response } from 'express';
import { db } from '../db/database';
import { AuthService } from '../services/auth';
import { OrganizerProfile, User } from '../types';
import { AuthenticatedRequest, VerifiedRequestUser, verifyFirebaseBearer } from './firebaseAuth';

/**
 * Ensures an organizer profile exists in SQLite for a user with ORGANIZER role.
 */
export function ensureSqliteOrganizerProfile(user: User): OrganizerProfile {
  const existing = Array.from(db.organizers.values()).find((o) => o.user_id === user.id);
  if (existing) return existing;

  const orgProfile: OrganizerProfile = {
    id: `org_${user.id}`,
    user_id: user.id,
    organization_name: `${user.name} Events`,
    is_verified: Boolean(user.is_verified),
    created_at: new Date().toISOString(),
  };
  db.organizers.set(orgProfile.id, orgProfile);
  return orgProfile;
}

/**
 * Synchronizes a cryptographically verified Firebase user into the local SQLite store.
 * Never allows clients to self-escalate to ADMIN.
 */
export function syncFirebaseUserToDb(
  firebaseUser: VerifiedRequestUser,
  preferredRole?: string,
): User {
  const now = new Date().toISOString();
  const normalizedEmail = firebaseUser.email.toLowerCase();

  let user = db.getUserById(firebaseUser.uid);
  if (!user && normalizedEmail && firebaseUser.emailVerified) {
    user = db.getUserByEmail(normalizedEmail);
  }

  if (user) {
    let changed = false;

    // A verified bootstrap-admin identity is authoritative. Client role
    // preferences must never downgrade or replace this server-assigned role.
    if (firebaseUser.isAdmin) {
      if (user.role !== 'ADMIN') {
        user.role = 'ADMIN';
        changed = true;
      }
    } else if (user.role !== 'ADMIN' && (preferredRole === 'CUSTOMER' || preferredRole === 'ORGANIZER')) {
      if (user.role !== preferredRole) {
        user.role = preferredRole;
        changed = true;
      }
    }

    if (!user.name && firebaseUser.name) {
      user.name = firebaseUser.name.slice(0, 120);
      changed = true;
    }
    if (firebaseUser.emailVerified && !user.is_verified) {
      user.is_verified = true;
      changed = true;
    }
    if (changed) {
      user.updated_at = now;
      db.users.set(user.id, user);
    }
    if (user.role === 'ORGANIZER') {
      ensureSqliteOrganizerProfile(user);
    }
    return user;
  }

  const assignedRole = firebaseUser.isAdmin ? 'ADMIN' : preferredRole === 'ORGANIZER' ? 'ORGANIZER' : 'CUSTOMER';

  const displayName = (
    firebaseUser.name ||
    (normalizedEmail ? normalizedEmail.split('@')[0] : '') ||
    'TicketWave Member'
  ).slice(0, 120);

  const newUser: User = {
    id: firebaseUser.uid,
    email: normalizedEmail,
    name: displayName,
    role: assignedRole,
    is_verified: firebaseUser.emailVerified,
    created_at: now,
    updated_at: now,
  };

  db.users.set(newUser.id, newUser);
  if (newUser.role === 'ORGANIZER') {
    ensureSqliteOrganizerProfile(newUser);
  }

  db.addAuditLog({
    actor_id: newUser.id,
    actor_role: newUser.role,
    action: 'USER_GOOGLE_SIGNIN_CREATED',
    entity_type: 'USER',
    entity_id: newUser.id,
    details_json: JSON.stringify({ email: newUser.email, role: newUser.role }),
  });

  return newUser;
}

/**
 * Resolves the authenticated SQLite User from either a verified Firebase ID token (preferred)
 * or a signed app JWT session token. Returns null when unauthenticated or suspended.
 */
export async function resolveRequestUser(req: Request): Promise<User | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return null;

  // 1. Primary: verify Firebase Google ID token (no IAM needed)
  const firebaseUser = await verifyFirebaseBearer(req);
  if (firebaseUser) {
    const synced = syncFirebaseUserToDb(firebaseUser);
    if (synced.is_suspended) return null;
    return synced;
  }

  // 2. Fallback: verify legacy app JWT session token (used by automated tests)
  try {
    const appUser = AuthService.getUserFromToken(token);
    if (appUser && !appUser.is_suspended) {
      return appUser;
    }
  } catch {
    // Ignore when JWT_SECRET is not configured in production
  }

  return null;
}

/**
 * Middleware accepting either a verified Firebase ID token (primary)
 * or a signed app JWT session token, populating req.verifiedUser consistently.
 */
export async function requireAppOrFirebaseAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required. Please sign in.' });
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    return res.status(401).json({ error: 'Authentication required. Please sign in.' });
  }

  // 1. Primary: verify Firebase ID token and sync local SQLite user ID
  const firebaseUser = await verifyFirebaseBearer(req);
  if (firebaseUser) {
    const synced = syncFirebaseUserToDb(firebaseUser);
    if (synced.is_suspended) {
      return res.status(403).json({ error: 'Your account has been suspended.' });
    }
    req.verifiedUser = {
      uid: synced.id,
      email: synced.email.toLowerCase(),
      emailVerified: firebaseUser.emailVerified,
      name: synced.name,
      isAdmin: synced.role === 'ADMIN',
    };
    return next();
  }

  // 2. Fallback: legacy app JWT session token
  try {
    const appUser = AuthService.getUserFromToken(token);
    if (appUser) {
      req.verifiedUser = {
        uid: appUser.id,
        email: appUser.email.toLowerCase(),
        emailVerified: true,
        name: appUser.name,
        isAdmin: appUser.role === 'ADMIN',
      };
      return next();
    }
  } catch {
    // Ignore if JWT_SECRET is unset
  }

  return res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
}
