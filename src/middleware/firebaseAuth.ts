import { NextFunction, Request, Response } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import fs from 'fs';
import path from 'path';

const ADMIN_EMAIL = 'adeotiisrael2022@gmail.com';

let adminInitialized = false;

function ensureAdminInit() {
  if (adminInitialized) return;
  try {
    const configPath = path.join(process.cwd(), 'firebase-applet-config.json');
    const raw = fs.readFileSync(configPath, 'utf-8');
    const firebaseConfig = JSON.parse(raw);
    if (!getApps().length) {
      // Initialize with projectId ONLY so verifyIdToken works without IAM permissions
      initializeApp({ projectId: firebaseConfig.projectId });
    } else {
      getApp();
    }
    adminInitialized = true;
  } catch (err) {
    console.error('Failed to initialize Firebase Admin token verifier:', err);
  }
}

export interface VerifiedRequestUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
  isAdmin: boolean;
}

export interface AuthenticatedRequest extends Request {
  verifiedUser?: VerifiedRequestUser;
}

export async function verifyFirebaseBearer(req: Request): Promise<VerifiedRequestUser | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return null;

  ensureAdminInit();
  try {
    const decoded = await getAuth().verifyIdToken(token);
    const email = (decoded.email || '').toLowerCase();
    const emailVerified = Boolean(decoded.email_verified);
    return {
      uid: decoded.uid,
      email,
      emailVerified,
      name: decoded.name,
      isAdmin: emailVerified && email === ADMIN_EMAIL,
    };
  } catch {
    return null;
  }
}

export async function requireFirebaseAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const user = await verifyFirebaseBearer(req);
  if (!user) {
    return res.status(401).json({ error: 'Authentication required. Please sign in.' });
  }
  req.verifiedUser = user;
  return next();
}

export async function requireFirebaseAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const user = await verifyFirebaseBearer(req);
  if (!user) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  if (!user.isAdmin) {
    return res.status(403).json({ error: 'Admin access required.' });
  }
  req.verifiedUser = user;
  return next();
}
